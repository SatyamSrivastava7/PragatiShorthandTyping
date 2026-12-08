import type { Express } from "express";
import { type Server } from "http";
import { storage } from "./storage";
import bcrypt from "bcryptjs";
import busboy from "busboy";
import { 
  insertUserSchema, 
  insertContentSchema, 
  insertResultSchema,
  insertPdfFolderSchema,
  insertPdfResourceSchema,
  insertSelectedCandidateSchema,
  insertGalleryImageSchema,
  insertSettingSchema,
  insertNoticeSchema,
  type HighCourtAttempt,
} from "@shared/schema";
import { z } from "zod";
import { fromZodError } from "zod-validation-error";
import { stripHtml, removeParaTokens, countWords } from "./htmlStripper";
import { scoreHighCourtTest } from "./highCourtScorer";
import { calculateShorthandResultMetrics } from "../client/src/lib/utils";

// Session user type
declare module "express-session" {
  interface SessionData {
    userId?: number;
  }
}

const ACCESS_MONTH_OPTIONS = [1, 3, 6, 12] as const;
type AccessMonths = (typeof ACCESS_MONTH_OPTIONS)[number];

function parseAccessMonths(value: unknown): AccessMonths | null {
  const months = typeof value === "number" ? value : Number(value);
  return ACCESS_MONTH_OPTIONS.includes(months as AccessMonths)
    ? (months as AccessMonths)
    : null;
}

function addAccessMonths(from: Date, months: AccessMonths): Date {
  const result = new Date(from);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
}

async function getRegistrationFee(months: AccessMonths): Promise<number> {
  const planSetting = await storage.getSetting(`registrationFee${months}Month`);
  if (planSetting) {
    const planFee = Number(planSetting.value);
    if (Number.isFinite(planFee) && planFee >= 0) return planFee;
  }

  const legacySetting = await storage.getSetting("registrationFee");
  const legacyFee = Number(legacySetting?.value);
  return Number.isFinite(legacyFee) && legacyFee >= 0 ? legacyFee * months : 0;
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  
  // ==================== AUTH ROUTES ====================
  
  // Helper function to validate parsed IDs
  const validateId = (id: number): boolean => !isNaN(id) && id > 0;

  const parseHighCourtPage = (req: any, defaultLimit: number) => {
    const requestedLimit = Number(req.query.limit);
    const requestedOffset = Number(req.query.offset);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 50)
      : defaultLimit;
    const offset = Number.isFinite(requestedOffset)
      ? Math.max(Math.trunc(requestedOffset), 0)
      : 0;
    return { limit, offset };
  };

  // Register
  app.post("/api/auth/register", async (req, res) => {
    try {
      const { paymentConfirmed, ...userData } = req.body;
      const accessMonths = parseAccessMonths(userData.accessMonths ?? 1);
      if (!accessMonths) {
        return res.status(400).json({ message: "Access period must be 1, 3, 6, or 12 months." });
      }
      const validatedData = insertUserSchema.parse({ ...userData, role: 'student', accessMonths });
      const paymentAmount = await getRegistrationFee(accessMonths);
      
      // Check if payment verification is required
      const paymentVerificationSetting = await storage.getSetting('requirePaymentVerification');
      const requirePaymentVerification = paymentVerificationSetting?.value === 'true';
      
      if (requirePaymentVerification && !paymentConfirmed) {
        return res.status(403).json({ 
          message: "Payment verification required. Please complete payment and confirm before registering." 
        });
      }
      
      // Check if user already exists
      const existingUser = await storage.getUserByMobile(validatedData.mobile);
      if (existingUser) {
        return res.status(400).json({ message: "User with this mobile number already exists" });
      }
      
      // Hash password
      const hashedPassword = await bcrypt.hash(validatedData.password, 10);
      
      // Retry logic for handling concurrent registrations
      const maxRetries = 5;
      let user = null;
      let lastError = null;
      
      for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
          // Generate student ID (PIPS + year + sequential number)
          const year = new Date().getFullYear().toString().slice(-2);
          const studentId = await storage.getNextStudentId(year);
          
          // Create user with isPaymentCompleted = false (requires admin approval)
          user = await storage.createUser({
            ...validatedData,
            password: hashedPassword,
            studentId,
            isPaymentCompleted: false,
            paymentAmount: String(paymentAmount),
          });
          break; // Success, exit retry loop
        } catch (error: any) {
          lastError = error;
          // Check if it's a duplicate key error on student_id (code 23505)
          if (error?.code === '23505' && error?.constraint === 'users_student_id_unique') {
            // Retry with a new student ID
            continue;
          }
          // For other errors, throw immediately
          throw error;
        }
      }
      
      if (!user) {
        console.error("Registration failed after retries:", lastError);
        return res.status(500).json({ message: "Registration failed due to high traffic. Please try again." });
      }
      
      // Don't auto-login students - they need admin approval first
      // Return success with pending approval message
      res.json({ 
        success: true,
        pendingApproval: true,
        studentId: user.studentId,
        message: "Your profile has been created successfully! Please contact the administrator to activate your account before you can log in."
      });
    } catch (error) {
      console.error("Registration error:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      res.status(500).json({ message: "Failed to register user" });
    }
  });

  // Request access renewal for an existing student.
  app.post("/api/auth/renew", async (req, res) => {
    try {
      const { mobile, password, accessMonths, paymentConfirmed } = req.body;
      const months = parseAccessMonths(accessMonths);
      if (!mobile || !password || !months) {
        return res.status(400).json({ message: "Mobile, password, and a valid access period are required." });
      }

      const paymentVerificationSetting = await storage.getSetting("requirePaymentVerification");
      const requirePaymentVerification = paymentVerificationSetting?.value === "true";
      if (requirePaymentVerification && !paymentConfirmed) {
        return res.status(403).json({
          message: "Payment verification required. Please complete payment and confirm before requesting renewal.",
        });
      }

      const user = await storage.getUserByMobileAndRole(mobile, "student");
      if (!user) {
        return res.status(404).json({ message: "Student account not found." });
      }

      const isValid = await bcrypt.compare(password, user.password);
      if (!isValid) {
        return res.status(401).json({ message: "Invalid credentials." });
      }

      const paymentAmount = await getRegistrationFee(months);
      const updated = await storage.updateUser(user.id, {
        accessMonths: months,
        paymentAmount: String(paymentAmount),
        isPaymentCompleted: false,
        accessEnabledAt: null,
        validUntil: null,
      });

      res.json({
        success: true,
        pendingApproval: true,
        accessMonths: months,
        paymentAmount,
        message: "Renewal request submitted. Please contact the administrator to activate your access.",
        user: updated,
      });
    } catch (error) {
      console.error("Access renewal error:", error);
      res.status(500).json({ message: "Failed to request access renewal." });
    }
  });
  
  // Login (Students only - admins must use /api/auth/admin-login)
  app.post("/api/auth/login", async (req, res) => {
    try {
      const { mobile, password } = req.body;
      
      if (!mobile || !password) {
        return res.status(400).json({ message: "Mobile and password are required" });
      }
      
      // Find student user (role-specific lookup allows same mobile for admin and student)
      const user = await storage.getUserByMobileAndRole(mobile, 'student');
      if (!user) {
        return res.status(401).json({ message: "Invalid credentials" });
      }
      
      // Verify password
      const isValid = await bcrypt.compare(password, user.password);
      if (!isValid) {
        return res.status(401).json({ message: "Invalid credentials" });
      }
      
      // Check if student access is disabled (payment not completed)
      if (user.role === 'student' && !user.isPaymentCompleted) {
        return res.status(403).json({ message: "Your access has been disabled. Please contact the administrator." });
      }
      
      // Check if student access has expired
      if (user.role === 'student' && user.validUntil) {
        const now = new Date();
        const validUntil = new Date(user.validUntil);
        if (now > validUntil) {
          // Auto-disable access when expired
          await storage.updateUser(user.id, { isPaymentCompleted: false, accessEnabledAt: null, validUntil: null });
          return res.status(403).json({ message: "Your access has expired. Please use the Renew Access option or contact the administrator." });
        }
      }
      
      // Set session
      req.session.userId = user.id;
      
      // Return user without password
      const { password: _, ...userWithoutPassword } = user;
      res.json({ user: userWithoutPassword });
    } catch (error) {
      res.status(500).json({ message: "Failed to login" });
    }
  });
  
  // Admin Login (Admin only)
  app.post("/api/auth/admin-login", async (req, res) => {
    try {
      const { mobile, password } = req.body;
      
      if (!mobile || !password) {
        return res.status(400).json({ message: "Mobile and password are required" });
      }
      
      // Find admin user (role-specific lookup allows same mobile for admin and student)
      const user = await storage.getUserByMobileAndRole(mobile, 'admin');
      if (!user) {
        return res.status(401).json({ message: "Invalid admin credentials" });
      }
      
      // Verify password
      const isValid = await bcrypt.compare(password, user.password);
      if (!isValid) {
        return res.status(401).json({ message: "Invalid admin credentials" });
      }
      
      // Set session and save it before responding
      req.session.userId = user.id;
      
      // Explicitly save session to ensure it's persisted before response
      await new Promise<void>((resolve, reject) => {
        req.session.save((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      
      // Return user without password
      const { password: _, ...userWithoutPassword } = user;
      res.json({ user: userWithoutPassword });
    } catch (error) {
      console.error("Admin login error:", error);
      res.status(500).json({ message: "Failed to login" });
    }
  });
  
  // Get current user
  app.get("/api/auth/me", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const user = await storage.getUser(req.session.userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      const { password, ...userWithoutPassword } = user;
      res.json({ user: userWithoutPassword });
    } catch (error) {
      res.status(500).json({ message: "Failed to get user" });
    }
  });

  // Get session (returns user or null, never 401)
  app.get("/api/auth/session", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.json({ user: null });
      }
      
      const user = await storage.getUser(req.session.userId);
      if (!user) {
        return res.json({ user: null });
      }
      
      // Check if student is disabled by admin
      if (user.role === 'student' && !user.isPaymentCompleted) {
        // Destroy session immediately
        req.session.destroy(() => {});
        return res.json({ user: null, disabled: true, message: "Your access has been disabled. Please contact the administrator." });
      }
      
      // Check if student access has expired
      if (user.role === 'student' && user.validUntil) {
        const now = new Date();
        const validUntil = new Date(user.validUntil);
        if (now > validUntil) {
          // Auto-disable access when expired
          await storage.updateUser(user.id, { isPaymentCompleted: false, accessEnabledAt: null, validUntil: null });
          // Destroy session
          req.session.destroy(() => {});
          return res.json({ user: null, expired: true, message: "Your access has expired. Please use the Renew Access option." });
        }
      }
      
      const { password, ...userWithoutPassword } = user;
      res.json({ user: userWithoutPassword });
    } catch (error) {
      res.json({ user: null });
    }
  });
  
  // Logout
  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ message: "Failed to logout" });
      }
      res.json({ message: "Logged out successfully" });
    });
  });

  // Reset password
  app.post("/api/auth/reset-password", async (req, res) => {
    try {
      const { studentId, mobile, city, newPassword } = req.body;
      
      if (!studentId || !mobile || !city || !newPassword) {
        return res.status(400).json({ message: "All fields are required" });
      }
      
      // Find user by mobile
      const user = await storage.getUserByMobile(mobile);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Verify studentId and city match
      if (user.studentId !== studentId || user.city?.toLowerCase() !== city.toLowerCase()) {
        return res.status(400).json({ message: "Details do not match our records" });
      }
      
      // Hash new password and update
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await storage.updateUser(user.id, { password: hashedPassword });
      
      res.json({ message: "Password reset successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to reset password" });
    }
  });
  
  // ==================== USER ROUTES ====================
  
  // Get all users (admin only)
  app.get("/api/users", async (req, res) => {
    try {
      // Check if user is authenticated and is an admin
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== 'admin') {
        return res.status(403).json({ message: "Forbidden: Admin access required" });
      }
      
      const role = req.query.role as string | undefined;
      const users = await storage.getAdminUserSummaries(role);
      res.json(users);
    } catch (error) {
      res.status(500).json({ message: "Failed to get users" });
    }
  });
  
  // Get user by ID
  app.get("/api/users/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid user ID" });
      }
      const user = await storage.getUser(id);
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      const { password, ...userWithoutPassword } = user;
      res.json(userWithoutPassword);
    } catch (error) {
      res.status(500).json({ message: "Failed to get user" });
    }
  });
  
  // Update user
  app.patch("/api/users/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid user ID" });
      }
      const updates = req.body;
      
      // If password is being updated, hash it
      if (updates.password) {
        updates.password = await bcrypt.hash(updates.password, 10);
      }
      
      // Handle access activation, plan changes, and disablement.
      const existingUser = await storage.getUser(id);
      if (existingUser) {
        const selectedMonths = updates.accessMonths !== undefined
          ? parseAccessMonths(updates.accessMonths)
          : null;

        if (updates.accessMonths !== undefined && !selectedMonths) {
          return res.status(400).json({ message: "Access period must be 1, 3, 6, or 12 months." });
        }

        if (selectedMonths) {
          const now = new Date();
          updates.accessMonths = selectedMonths;
          updates.paymentAmount = String(await getRegistrationFee(selectedMonths));
          updates.isPaymentCompleted = true;
          updates.accessEnabledAt = now;
          updates.validUntil = addAccessMonths(now, selectedMonths);
        } else if (updates.isPaymentCompleted === true) {
          const months = parseAccessMonths(existingUser.accessMonths) || 1;
          const now = new Date();
          updates.accessMonths = months;
          updates.paymentAmount = String(await getRegistrationFee(months));
          updates.accessEnabledAt = now;
          updates.validUntil = addAccessMonths(now, months);
        } else if (updates.isPaymentCompleted === false) {
          updates.accessEnabledAt = null;
          updates.validUntil = null;
        }
      }
      
      const user = await storage.updateUser(id, updates);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      const { password, ...userWithoutPassword } = user;
      res.json(userWithoutPassword);
    } catch (error) {
      res.status(500).json({ message: "Failed to update user" });
    }
  });
  
  // Delete user
  app.delete("/api/users/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid user ID" });
      }
      const success = await storage.deleteUser(id);
      
      if (!success) {
        return res.status(404).json({ message: "User not found" });
      }
      
      res.json({ message: "User deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete user" });
    }
  });
  
  // ==================== TEST FOLDER ROUTES ====================
  
  // Get latest test folders by language (for student dashboard - limited to 6)
  app.get("/api/test-folders/latest", async (req, res) => {
    try {
      const language = req.query.language as string | undefined;
      const type = req.query.type as string | undefined;
      const limit = parseInt(req.query.limit as string) || 6;
      const offset = parseInt(req.query.offset as string) || 0;
      if (!language) {
        return res.status(400).json({ message: "language parameter is required" });
      }
      // For student dashboard, only show folders with enabled content
      const folders = await storage.getLatestTestFoldersByLanguage(language, limit, offset, type, true);
      res.json(folders);
    } catch (error) {
      console.error("Error fetching latest test folders:", error);
      res.status(500).json({ message: "Failed to fetch latest test folders" });
    }
  });

  // Get test folders by language
  app.get("/api/test-folders", async (req, res) => {
    try {
      const language = req.query.language as string | undefined;
      const type = req.query.type as string | undefined;
      if (!language) {
        return res.status(400).json({ message: "language parameter is required" });
      }
      const folders = await storage.getTestFoldersByLanguage(language, type);
      res.json(folders || []);
    } catch (error) {
      console.error("Error fetching test folders:", error);
      res.status(500).json({ message: "Failed to fetch test folders", error: error instanceof Error ? error.message : String(error) });
    }
  });

  // Create test folder
  app.post("/api/test-folders", async (req, res) => {
    try {
      const { name, language, type } = req.body;
      if (!name || !language) {
        return res.status(400).json({ message: "name and language are required" });
      }
      const folder = await storage.createTestFolder({ name, language, type: type || "typing" });
      res.status(201).json(folder);
    } catch (error) {
      console.error("Error creating test folder:", error);
      res.status(500).json({ message: "Failed to create test folder" });
    }
  });

  // Update test folder
  app.patch("/api/test-folders/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const { name } = req.body;
      if (!name) {
        return res.status(400).json({ message: "name is required" });
      }
      const folder = await storage.updateTestFolder(id, { name });
      if (!folder) {
        return res.status(404).json({ message: "Folder not found" });
      }
      res.json(folder);
    } catch (error) {
      console.error("Error updating test folder:", error);
      res.status(500).json({ message: "Failed to update test folder" });
    }
  });

  // Delete test folder
  app.delete("/api/test-folders/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      await storage.deleteTestFolder(id);
      res.json({ message: "Folder deleted successfully" });
    } catch (error) {
      console.error("Error deleting test folder:", error);
      res.status(500).json({ message: "Failed to delete test folder" });
    }
  });

  // ==================== CONTENT ROUTES ====================
  
  // Get all content list (lightweight - excludes text field)
  app.get("/api/content/list", async (req, res) => {
    try {
      const type = req.query.type as string | undefined;
      const content = await storage.getAllContentList(type);
      res.json(content);
    } catch (error) {
      console.error("Error fetching content list:", error);
      res.status(500).json({ message: "Failed to get content", error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  // Get enabled content list (lightweight - excludes text field)
  app.get("/api/content/enabled/list", async (req, res) => {
    try {
      const type = req.query.type as string | undefined;
      const language = req.query.language as string | undefined;
      const folderId = req.query.folderId ? Number(req.query.folderId as string) : undefined;
      let limit = req.query.limit ? Number(req.query.limit as string) : undefined;
      let offset = req.query.offset ? Number(req.query.offset as string) : undefined;
      if (!Number.isFinite(limit as number)) limit = undefined;
      if (!Number.isFinite(offset as number)) offset = undefined;

      // If pagination or filters provided, use paged method
      if (type || language || folderId || typeof limit === 'number' || typeof offset === 'number') {
        const content = await storage.getEnabledContentListPaged(type, language, folderId, limit, offset);
        return res.json(content);
      }

      const content = await storage.getEnabledContentList();
      res.json(content);
    } catch (error) {
      console.error("Error fetching enabled content list:", error);
      res.status(500).json({ message: "Failed to get content", error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  // Get content counts grouped by type (optionally only enabled)
  app.get("/api/content/counts", async (req, res) => {
    try {
      const enabledParam = req.query.enabled as string | undefined;
      const enabled = enabledParam === undefined ? undefined : (enabledParam === 'true');
      const counts = await storage.getContentCounts(enabled as any);
      res.json(counts);
    } catch (error) {
      console.error("Error fetching content counts:", error);
      res.status(500).json({ message: "Failed to get content counts", error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  // Get all content (full data including text)
  app.get("/api/content", async (req, res) => {
    try {
      const type = req.query.type as string | undefined;
      const dateFor = req.query.dateFor as string | undefined;
      
      let content;
      if (dateFor) {
        content = await storage.getContentByDate(dateFor, type);
      } else {
        content = await storage.getAllContent(type);
      }
      
      res.json(content);
    } catch (error) {
      console.error("Error fetching content:", error);
      res.status(500).json({ message: "Failed to get content", error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  // Get enabled content only (full data)
  app.get("/api/content/enabled", async (req, res) => {
    try {
      const content = await storage.getEnabledContent();
      res.json(content);
    } catch (error) {
      console.error("Error fetching enabled content:", error);
      res.status(500).json({ message: "Failed to get content", error: error instanceof Error ? error.message : "Unknown error" });
    }
  });
  
  // Get content by ID
  app.get("/api/content/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const content = await storage.getContent(id);
      
      if (!content) {
        return res.status(404).json({ message: "Content not found" });
      }
      
      res.json(content);
    } catch (error) {
      res.status(500).json({ message: "Failed to get content" });
    }
  });

  // Get PDF file for Pitman tests (on-demand, minimizes initial download size)
  app.get("/api/content/:id/pdf", async (req, res) => {
    // Set content-type immediately for all responses
    res.setHeader('Content-Type', 'application/json');
    
    try {
      const id = parseInt(req.params.id);
      
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid content ID" });
      }

      const pdfData = await storage.getContentPdf(id);
      
      if (!pdfData) {
        return res.status(404).json({ message: "Content not found" });
      }

      if (!pdfData.pdfFile) {
        return res.status(404).json({ message: "PDF not available" });
      }
      
      res.setHeader('Cache-Control', 'no-cache');
      return res.json({ pdfFile: pdfData.pdfFile });
    } catch (error) {
      console.error("Error fetching PDF:", error);
      res.status(500).json({ message: "Failed to get PDF" });
    }
  });
  
  // Create content (with FormData using busboy for streaming file uploads)
  app.post("/api/content/upload", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const uploadUser = await storage.getUser(req.session.userId);
      if (!uploadUser || uploadUser.role !== 'admin') {
        return res.status(403).json({ message: "Admin access required" });
      }
      const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100MB limit
      const formData: Record<string, string> = {};
      let fileSize = 0;

      return new Promise<void>((resolve, reject) => {
        const bb = busboy({ 
          headers: req.headers,
          limits: {
            fileSize: MAX_FILE_SIZE,
          }
        });

        // Skip file handling - audio uploads are no longer supported
        bb.on('file', (name: string, file: any) => {
          // Ignore all files - no audio uploads
          file.resume();
        });

        // Handle form fields
        bb.on('field', (name: string, value: string) => {
          formData[name] = value;
        });

        // Handle form completion
        bb.on('finish', async () => {
          try {
            // Parse video links if provided
            const videoData: Record<string, string | undefined> = {};
            if (formData.video60wpm) videoData.video60wpm = formData.video60wpm;
            if (formData.video80wpm) videoData.video80wpm = formData.video80wpm;
            if (formData.video100wpm) videoData.video100wpm = formData.video100wpm;
            if (formData.video120wpm) videoData.video120wpm = formData.video120wpm;

            const validatedData = insertContentSchema.parse({
              title: formData.title,
              type: formData.type,
              text: formData.text,
              duration: parseInt(formData.duration),
              dateFor: formData.dateFor,
              language: formData.language || 'english',
              autoScroll: formData.autoScroll === 'true',
              ...videoData,
            });

            const content = await storage.createContent(validatedData);
            res.status(201).json(content);
            resolve();
          } catch (error) {
            if (!res.headersSent) {
              if (error instanceof z.ZodError) {
                res.status(400).json({ message: fromZodError(error).message });
              } else {
                res.status(500).json({ message: "Failed to create content" });
              }
            }
            reject(error);
          }
        });

        // Handle errors
        bb.on('error', (err: Error) => {
          if (!res.headersSent) {
            res.status(400).json({ message: `Upload error: ${err.message}` });
          }
          reject(err);
        });

        // Pipe request to busboy
        req.pipe(bb);
      });
    } catch (error) {
      if (!res.headersSent) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: fromZodError(error).message });
        }
        res.status(500).json({ message: "Failed to create content" });
      }
    }
  });

  // Create content (original JSON endpoint)
  app.post("/api/content", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== 'admin') {
        return res.status(403).json({ message: "Admin access required" });
      }
      const validatedData = insertContentSchema.parse(req.body);
      const content = await storage.createContent(validatedData);
      res.status(201).json(content);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      res.status(500).json({ message: "Failed to create content" });
    }
  });
  
  // Update content
  app.patch("/api/content/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const content = await storage.updateContent(id, req.body);
      
      if (!content) {
        return res.status(404).json({ message: "Content not found" });
      }
      
      res.json(content);
    } catch (error) {
      res.status(500).json({ message: "Failed to update content" });
    }
  });
  
  // Toggle content (lightweight - only returns id and isEnabled, no text/audioUrl)
  // Supports both POST and PATCH
  app.post("/api/content/:id/toggle", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const result = await storage.toggleContentLightweight(id);
      
      if (!result) {
        return res.status(404).json({ message: "Content not found" });
      }
      
      // Return only id and isEnabled (no large fields like text/audioUrl)
      // This prevents downloading large audio files on toggle
      res.json(result);
    } catch (error) {
      console.error("Error toggling content:", error);
      res.status(500).json({ message: "Failed to toggle content" });
    }
  });

  app.patch("/api/content/:id/toggle", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const result = await storage.toggleContentLightweight(id);
      
      if (!result) {
        return res.status(404).json({ message: "Content not found" });
      }
      
      // Return only id and isEnabled (no large fields like text/audioUrl)
      // This prevents downloading large audio files on toggle
      res.json(result);
    } catch (error) {
      console.error("Error toggling content:", error);
      res.status(500).json({ message: "Failed to toggle content" });
    }
  });
  
  // Delete content
  app.delete("/api/content/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid content ID" });
      }
      const success = await storage.deleteContent(id);
      
      if (!success) {
        return res.status(404).json({ message: "Content not found" });
      }
      
      res.json({ message: "Content deleted successfully" });
    } catch (error) {
      console.error("Delete content error:", error);
      res.status(500).json({ message: "Failed to delete content" });
    }
  });
  
  // ==================== RESULTS ROUTES ====================
  
  // Get all results
  app.get("/api/results", async (req, res) => {
    try {
      const studentId = req.query.studentId ? parseInt(req.query.studentId as string) : undefined;
      const contentId = req.query.contentId ? parseInt(req.query.contentId as string) : undefined;
      const type = req.query.type as string | undefined;
      let limit = req.query.limit ? Number(req.query.limit as string) : undefined;
      let offset = req.query.offset ? Number(req.query.offset as string) : undefined;
      if (!Number.isFinite(limit as number)) limit = undefined;
      if (!Number.isFinite(offset as number)) offset = undefined;

      // If filters or pagination provided, use paged method
      if (type || typeof limit === 'number' || typeof offset === 'number' || typeof studentId === 'number') {
        const paged = await storage.getResultsPaged(type, studentId, limit, offset);
        return res.json(paged);
      }

      // Backwards-compatible behavior
      if (studentId) {
        const r = await storage.getResultsByStudent(studentId, type);
        return res.json(r);
      }
      if (contentId) {
        const r = await storage.getResultsByContent(contentId);
        return res.json(r);
      }

      const all = await storage.getAllResults();
      res.json(all);
    } catch (error) {
      res.status(500).json({ message: "Failed to get results" });
    }
  });

  // Get results counts (grouped by content type) - optional studentId
  app.get("/api/results/counts", async (req, res) => {
    try {
      const studentId = req.query.studentId ? parseInt(req.query.studentId as string) : undefined;
      const counts = await storage.getResultCounts(studentId);
      res.json(counts);
    } catch (error) {
      console.error("Error fetching result counts:", error);
      res.status(500).json({ message: "Failed to get result counts", error: error instanceof Error ? error.message : "Unknown error" });
    }
  });

  // Get results by student ID (URL pattern) - supports ?type=typing or ?type=shorthand
  app.get("/api/results/student/:studentId", async (req, res) => {
    try {
      const studentId = parseInt(req.params.studentId);
      const contentType = req.query.type as string | undefined;
      const results = await storage.getResultsByStudent(studentId, contentType);
      res.json(results);
    } catch (error) {
      res.status(500).json({ message: "Failed to get results" });
    }
  });
  
  // Get result by ID
  app.get("/api/results/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const result = await storage.getResult(id);
      
      if (!result) {
        return res.status(404).json({ message: "Result not found" });
      }
      
      res.json(result);
    } catch (error) {
      res.status(500).json({ message: "Failed to get result" });
    }
  });

  // Bulk fetch results by IDs (POST) - returns authoritative DB records for given result IDs
  app.post("/api/results/bulk", async (req, res) => {
    try {
      const ids = req.body?.ids;
      if (!Array.isArray(ids)) {
        return res.status(400).json({ message: "Invalid payload, expected { ids: number[] }" });
      }

      // Convert to numbers and filter invalid
      const numericIds = ids.map((i: any) => Number(i)).filter((n: number) => Number.isFinite(n));
      if (numericIds.length === 0) return res.json([]);

      const results = await storage.getResultsByIds(numericIds);
      res.json(results);
    } catch (error) {
      console.error("Error in bulk results fetch:", error);
      res.status(500).json({ message: "Failed to fetch results" });
    }
  });
  
  // Create result
  app.post("/api/results", async (req, res) => {
    try {
      // Get current user from session
      const userId = req.session.userId;
      if (!userId) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ message: "User not found" });
      }
      
      // Get content details
      const contentItem = await storage.getContent(req.body.contentId);
      if (!contentItem) {
        console.error("Content not found for contentId:", req.body.contentId);
        return res.status(404).json({ message: "Content not found" });
      }
      
      console.log("Creating result for content:", { contentId: contentItem.id, contentType: contentItem.type, contentTitle: contentItem.title });
      
      // ===== Store 4 versions for proper metrics & rendering =====
      // 1. Original text WITH HTML (for rendering/PDF)
      const originalTextWithHtml = contentItem.text;
      
      // 2. Original text WITHOUT HTML (for metrics calculation)
      const originalTextClean = stripHtml(contentItem.text);
      
      // 3. Typed text as sent by client (with PARA_TOKENs for rendering)
      const typedTextWithPara =
        typeof req.body.typedText === "string" ? req.body.typedText : "";
      
      // 4. Typed text WITHOUT HTML or PARA_TOKENs (for metrics calculation)
      const typedTextClean = stripHtml(removeParaTokens(req.body.typedText));
      
      // Validate metrics using clean text
      const recalculatedWords = countWords(typedTextClean, false);
      const clientWords = parseFloat(req.body.words) || 0;
      const clientMistakes = parseFloat(req.body.mistakes) || 0;
      const shorthandMetrics = contentItem.type === "shorthand"
        ? calculateShorthandResultMetrics(
            originalTextWithHtml,
            typedTextWithPara,
            contentItem.duration,
          )
        : null;
      
      // Use recalculated words if there's a significant difference (catches HTML stripping issues)
      const wordsToUse = shorthandMetrics
        ? shorthandMetrics.words
        : recalculatedWords > 0 && recalculatedWords !== clientWords
          ? recalculatedWords
          : clientWords;
      const mistakesToUse = shorthandMetrics?.mistakes ?? clientMistakes;
      const halfMistakesToUse = shorthandMetrics
        ? String(shorthandMetrics.halfMistakes)
        : req.body.halfMistakes;
      
      // Calculate pass/fail based on 5% mistake rule using validated metrics
      const mistakePercentage = wordsToUse > 0 ? (mistakesToUse / wordsToUse) * 100 : 0;
      const calculatedResult = shorthandMetrics?.result
        ?? (mistakePercentage > 5 ? 'Fail' : 'Pass');
      
      // Build complete result data with all 4 text versions
      const resultData = {
        ...req.body,
        studentId: user.id,
        studentDisplayId: user.studentId,
        studentName: user.name,
        contentTitle: contentItem.title,
        contentType: contentItem.type,
        // Store all 4 versions
        originalText: originalTextWithHtml,
        originalTextClean: originalTextClean,
        typedText: typedTextWithPara,
        typedTextClean: typedTextClean,
        language: contentItem.language || 'english',
        // Use validated metrics
        words: wordsToUse,
        mistakes: String(mistakesToUse),
        halfMistakes: halfMistakesToUse,
        result: calculatedResult,
      };
      
      const validatedData = insertResultSchema.parse(resultData);
      console.log("Validated result data:", { id: validatedData.contentId, type: validatedData.contentType, words: validatedData.words });
      const result = await storage.createResult(validatedData);
      console.log("Result created successfully:", { resultId: result.id, contentType: result.contentType });
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof z.ZodError) {
        console.error("Zod validation error:", fromZodError(error).message);
        return res.status(400).json({ message: fromZodError(error).message });
      }
      console.error("Result creation error:", error);
      res.status(500).json({ message: "Failed to create result" });
    }
  });
  
  // Delete result
  app.delete("/api/results/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deleteResult(id);
      
      if (!success) {
        return res.status(404).json({ message: "Result not found" });
      }
      
      res.json({ message: "Result deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete result" });
    }
  });
  
  // ==================== PDF FOLDER ROUTES ====================
  
  // Support both /api/pdf-folders and /api/pdf/folders
  app.get("/api/pdf-folders", async (req, res) => {
    try {
      const folders = await storage.getAllPdfFolders();
      res.json(folders);
    } catch (error) {
      res.status(500).json({ message: "Failed to get folders" });
    }
  });

  app.get("/api/pdf/folders", async (req, res) => {
    try {
      const folders = await storage.getAllPdfFolders();
      res.json(folders);
    } catch (error) {
      res.status(500).json({ message: "Failed to get folders" });
    }
  });
  
  app.post("/api/pdf-folders", async (req, res) => {
    try {
      const validatedData = insertPdfFolderSchema.parse(req.body);
      const folder = await storage.createPdfFolder(validatedData);
      res.status(201).json(folder);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      res.status(500).json({ message: "Failed to create folder" });
    }
  });

  app.post("/api/pdf/folders", async (req, res) => {
    try {
      const validatedData = insertPdfFolderSchema.parse(req.body);
      const folder = await storage.createPdfFolder(validatedData);
      res.status(201).json(folder);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      res.status(500).json({ message: "Failed to create folder" });
    }
  });
  
  app.delete("/api/pdf-folders/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deletePdfFolder(id);
      
      if (!success) {
        return res.status(404).json({ message: "Folder not found" });
      }
      
      res.json({ message: "Folder deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete folder" });
    }
  });

  app.delete("/api/pdf/folders/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deletePdfFolder(id);
      
      if (!success) {
        return res.status(404).json({ message: "Folder not found" });
      }
      
      res.json({ message: "Folder deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete folder" });
    }
  });
  
  // ==================== PDF RESOURCE ROUTES ====================
  
  // Support both /api/pdf-resources and /api/pdf/resources
  app.get("/api/pdf-resources", async (req, res) => {
    try {
      const folderId = req.query.folderId ? parseInt(req.query.folderId as string) : undefined;
      
      let resources;
      if (folderId) {
        resources = await storage.getPdfResourcesByFolder(folderId);
      } else {
        resources = await storage.getAllPdfResources();
      }
      
      res.json(resources);
    } catch (error) {
      res.status(500).json({ message: "Failed to get resources" });
    }
  });

  app.get("/api/pdf/resources", async (req, res) => {
    try {
      const folderId = req.query.folderId ? parseInt(req.query.folderId as string) : undefined;
      
      let resources;
      if (folderId) {
        resources = await storage.getPdfResourcesByFolder(folderId);
      } else {
        resources = await storage.getAllPdfResources();
      }
      
      res.json(resources);
    } catch (error) {
      res.status(500).json({ message: "Failed to get resources" });
    }
  });
  
  app.post("/api/pdf-resources", async (req, res) => {
    try {
      const validatedData = insertPdfResourceSchema.parse(req.body);
      const resource = await storage.createPdfResource(validatedData);
      res.status(201).json(resource);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      res.status(500).json({ message: "Failed to create resource" });
    }
  });

  app.post("/api/pdf/resources", async (req, res) => {
    try {
      const validatedData = insertPdfResourceSchema.parse(req.body);
      const resource = await storage.createPdfResource(validatedData);
      res.status(201).json(resource);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      res.status(500).json({ message: "Failed to create resource" });
    }
  });
  
  app.patch("/api/pdf-resources/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const resource = await storage.updatePdfResource(id, req.body);
      
      if (!resource) {
        return res.status(404).json({ message: "Resource not found" });
      }
      
      res.json(resource);
    } catch (error) {
      res.status(500).json({ message: "Failed to update resource" });
    }
  });
  
  app.delete("/api/pdf-resources/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deletePdfResource(id);
      
      if (!success) {
        return res.status(404).json({ message: "Resource not found" });
      }
      
      res.json({ message: "Resource deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete resource" });
    }
  });

  app.delete("/api/pdf/resources/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deletePdfResource(id);
      
      if (!success) {
        return res.status(404).json({ message: "Resource not found" });
      }
      
      res.json({ message: "Resource deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete resource" });
    }
  });

  // PDF Purchase route
  app.post("/api/pdf/purchase/:pdfId", async (req, res) => {
    try {
      const pdfId = parseInt(req.params.pdfId);
      const userId = req.session.userId;
      
      if (!userId) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Add pdfId to user's purchasedPdfs
      const purchasedPdfs = user.purchasedPdfs || [];
      if (!purchasedPdfs.includes(pdfId.toString())) {
        purchasedPdfs.push(pdfId.toString());
        await storage.updateUser(userId, { purchasedPdfs });
      }
      
      res.json({ message: "PDF purchased successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to purchase PDF" });
    }
  });
  
  // Consume PDF purchase (remove from purchased list after download)
  app.post("/api/pdf/consume/:pdfId", async (req, res) => {
    try {
      const pdfId = parseInt(req.params.pdfId);
      const userId = req.session.userId;
      
      if (!userId) {
        return res.status(401).json({ message: "Not authenticated" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Remove pdfId from user's purchasedPdfs
      const purchasedPdfs = (user.purchasedPdfs || []).filter(id => id !== pdfId.toString());
      await storage.updateUser(userId, { purchasedPdfs });
      
      res.json({ message: "PDF purchase consumed" });
    } catch (error) {
      res.status(500).json({ message: "Failed to consume PDF purchase" });
    }
  });
  
  
  
  // ==================== SELECTED CANDIDATES ROUTES ====================
  
  app.get("/api/selected-candidates", async (req, res) => {
    try {
      const candidates = await storage.getAllSelectedCandidates();
      res.json(candidates);
    } catch (error) {
      res.status(500).json({ message: "Failed to get candidates" });
    }
  });
  
  app.post("/api/selected-candidates", async (req, res) => {
    try {
      const validatedData = insertSelectedCandidateSchema.parse(req.body);
      const candidate = await storage.createSelectedCandidate(validatedData);
      res.status(201).json(candidate);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      res.status(500).json({ message: "Failed to create candidate" });
    }
  });
  
  app.delete("/api/selected-candidates/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deleteSelectedCandidate(id);
      
      if (!success) {
        return res.status(404).json({ message: "Candidate not found" });
      }
      
      res.json({ message: "Candidate deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete candidate" });
    }
  });
  
  // ==================== GALLERY ROUTES ====================
  
  app.get("/api/gallery", async (req, res) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit as string) : 18;
      const offset = req.query.offset ? Number(req.query.offset as string) : 0;
      
      const images = await storage.getGalleryImagesPaged(limit, offset);
      res.json(images);
    } catch (error) {
      res.status(500).json({ message: "Failed to get images" });
    }
  });
  
  app.post("/api/gallery", async (req, res) => {
    try {
      const validatedData = insertGalleryImageSchema.parse(req.body);
      const image = await storage.createGalleryImage(validatedData);
      res.status(201).json({ url: image.url });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      res.status(500).json({ message: "Failed to create image" });
    }
  });
  
  app.delete("/api/gallery/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const success = await storage.deleteGalleryImage(id);
      
      if (!success) {
        return res.status(404).json({ message: "Image not found" });
      }
      
      res.json({ message: "Image deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete image" });
    }
  });

  // Delete gallery image by URL (body-based)
  app.delete("/api/gallery", async (req, res) => {
    try {
      const { url } = req.body;
      if (!url) {
        return res.status(400).json({ message: "URL is required" });
      }
      
      // Find image by URL and delete
      const images = await storage.getAllGalleryImages();
      const image = images.find(img => img.url === url);
      
      if (!image) {
        return res.status(404).json({ message: "Image not found" });
      }
      
      const success = await storage.deleteGalleryImage(image.id);
      if (!success) {
        return res.status(404).json({ message: "Image not found" });
      }
      
      res.json({ message: "Image deleted successfully" });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete image" });
    }
  });

  // Get featured gallery images (first 10)
  app.get("/api/gallery/featured", async (req, res) => {
    try {
      const images = await storage.getFeaturedGalleryImages();
      console.log('Featured gallery images fetched:', {
        count: images.length,
        images: images.map((img: any) => ({ id: img.id, order: img.order, hasUrl: !!img.url, urlLength: img.url?.length }))
      });
      // Ensure response has all fields
      res.json(images.map((img: any) => ({
        id: img.id,
        url: img.url,
        order: img.order,
        createdAt: img.createdAt,
      })));
    } catch (error) {
      console.error('Error fetching featured gallery images:', error);
      res.status(500).json({ message: "Failed to get featured images" });
    }
  });

  // Update gallery image order (admin only)
  app.post("/api/gallery/order", async (req, res) => {
    try {
      // Check if user is authenticated and is admin
      if (!req.session.userId) {
        return res.status(403).json({ message: "Unauthorized" });
      }

      const user = await storage.getUser(req.session.userId);
      if (!user || user.role !== 'admin') {
        return res.status(403).json({ message: "Unauthorized" });
      }

      const { imageIds } = req.body;
      if (!Array.isArray(imageIds)) {
        return res.status(400).json({ message: "imageIds must be an array" });
      }

      // Limit to 10 images
      if (imageIds.length > 10) {
        return res.status(400).json({ message: "Maximum 10 images allowed" });
      }

      const success = await storage.updateGalleryImageOrder(imageIds);
      if (success) {
        res.json({ message: "Gallery order updated successfully" });
      } else {
        res.status(500).json({ message: "Failed to update order" });
      }
    } catch (error) {
      res.status(500).json({ message: "Failed to update order" });
    }
  });
  
  // ==================== SETTINGS ROUTES ====================
  
  const serializeSettings = (settingsArray: Awaited<ReturnType<typeof storage.getAllSettings>>, hasQrCode: boolean) => {
    const settingsObj: Record<string, any> = { hasQrCode };
    for (const s of settingsArray) {
      if (s.key === 'registrationFee' || /^registrationFee(1|3|6|12)Month$/.test(s.key)) {
        settingsObj.registrationFee = Number(s.value) || 0;
        if (s.key !== 'registrationFee') {
          settingsObj[s.key] = Number(s.value) || 0;
        }
      } else if (['autoScrollEnabled', 'showRegistrationFee', 'showQrCode', 'requirePaymentVerification'].includes(s.key)) {
        settingsObj[s.key] = s.value === 'true';
      } else {
        settingsObj[s.key] = s.value;
      }
    }
    return settingsObj;
  };

  // QR data is intentionally fetched separately because it is a large data URL.
  app.get("/api/settings/qr-code", async (req, res) => {
    try {
      const setting = await storage.getSetting("qrCodeUrl");
      res.json({ qrCodeUrl: setting?.value || "" });
    } catch (error) {
      res.status(500).json({ message: "Failed to get QR code" });
    }
  });

  app.get("/api/settings", async (req, res) => {
    try {
      const key = req.query.key as string | undefined;
      
      if (key) {
        const setting = await storage.getSetting(key);
        if (!setting) {
          return res.status(404).json({ message: "Setting not found" });
        }
        res.json(setting);
      } else {
        const [settingsArray, qrCodeSetting] = await Promise.all([
          storage.getSettingsWithoutQrCode(),
          storage.getSetting("qrCodeUrl"),
        ]);
        res.json(serializeSettings(settingsArray, Boolean(qrCodeSetting?.value)));
      }
    } catch (error) {
      res.status(500).json({ message: "Failed to get settings" });
    }
  });
  
  app.post("/api/settings", async (req, res) => {
    try {
      const validatedData = insertSettingSchema.parse(req.body);
      const setting = await storage.upsertSetting(validatedData);
      res.json(setting);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      res.status(500).json({ message: "Failed to upsert setting" });
    }
  });

  // Update settings (PATCH - update multiple settings at once)
  app.patch("/api/settings", async (req, res) => {
    try {
      const updates = req.body;
      
      // Update each setting provided in the body
      for (const [key, value] of Object.entries(updates)) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
          await storage.upsertSetting({ key, value: String(value) });
        }
      }
      
      // Return all settings after update in object format
      const [settingsArray, qrCodeSetting] = await Promise.all([
        storage.getSettingsWithoutQrCode(),
        storage.getSetting("qrCodeUrl"),
      ]);
      res.json(serializeSettings(settingsArray, Boolean(qrCodeSetting?.value)));
    } catch (error) {
      res.status(500).json({ message: "Failed to update settings" });
    }
  });

  // ==================== NOTICES ROUTES ====================

  // Get all active notices (public endpoint)
  app.get("/api/notices", async (req, res) => {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : undefined;
      const includeInactive = req.query.include_inactive === 'true' || req.query.include_inactive === '1';

      if (includeInactive) {
        // require admin
        if (!req.session.userId) return res.status(401).json({ message: 'Unauthorized' });
        const user = await storage.getUser(req.session.userId);
        if (user?.role !== 'admin') return res.status(403).json({ message: 'Admin access required' });
        const notices = await storage.getAllNoticeSummaries(limit, offset);
        return res.json(notices);
      }

      const notices = await storage.getActiveNoticeSummaries(limit, offset);
      res.json(notices);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch notices" });
    }
  });

  // Get all notices (admin only)
  app.get("/api/notices/all", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      
      const user = await storage.getUser(req.session.userId);
      if (user?.role !== 'admin') {
        return res.status(403).json({ message: "Admin access required" });
      }

      const notices = await storage.getAllNoticeSummaries();
      res.json(notices);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch notices" });
    }
  });

  // Get a notice PDF only when a user explicitly requests the attachment.
  app.get("/api/notices/:id/pdf", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid notice ID" });
      }

      const notice = await storage.getNoticePdf(id);
      if (!notice || !notice.pdfUrl) {
        return res.status(404).json({ message: "Notice PDF not found" });
      }

      if (!notice.isActive) {
        if (!req.session.userId) {
          return res.status(404).json({ message: "Notice PDF not found" });
        }
        const user = await storage.getUser(req.session.userId);
        if (user?.role !== "admin") {
          return res.status(404).json({ message: "Notice PDF not found" });
        }
      }

      res.json({ pdfUrl: notice.pdfUrl });
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch notice PDF" });
    }
  });

  // Create notice (admin only)
  app.post("/api/notices", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const user = await storage.getUser(req.session.userId);
      if (user?.role !== 'admin') {
        return res.status(403).json({ message: "Admin access required" });
      }

      // Handle both JSON and multipart/form-data (for PDF uploads)
      let noticeData: any = {};

      if (req.is('multipart/form-data')) {
        // Parse multipart data
        const bb = busboy({ headers: req.headers });
        const fields: Record<string, string> = {};
        let pdfFile: Buffer | null = null;
        let pdfMimeType: string | null = null;

        await new Promise((resolve, reject) => {
          bb.on('file', (fieldname, file, info) => {
            if (fieldname === 'pdf') {
              const chunks: Buffer[] = [];
              file.on('data', (data) => chunks.push(data));
              file.on('end', () => {
                pdfFile = Buffer.concat(chunks);
                pdfMimeType = info.mimeType;
              });
            }
          });

          bb.on('field', (fieldname, val) => {
            fields[fieldname] = val;
          });

          bb.on('close', resolve);
          bb.on('error', reject);
          
          req.pipe(bb);
        });

        noticeData = {
          heading: fields.heading,
          content: fields.content,
          pdfUrl: pdfFile ? `data:${pdfMimeType};base64,${(pdfFile as Buffer).toString('base64')}` : null,
        };
      } else {
        // JSON request
        noticeData = {
          heading: req.body.heading,
          content: req.body.content,
          pdfUrl: req.body.pdfUrl || null,
        };
      }

      const validatedData = insertNoticeSchema.parse(noticeData);
      const notice = await storage.createNotice(validatedData);
      res.json(notice);
    } catch (error) {
      console.error('Notice creation error:', error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: fromZodError(error).message });
      }
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      res.status(500).json({ message: `Failed to create notice: ${errorMessage}` });
    }
  });

  // Update notice (admin only)
  app.patch("/api/notices/:id", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const user = await storage.getUser(req.session.userId);
      if (user?.role !== 'admin') {
        return res.status(403).json({ message: "Admin access required" });
      }

      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid notice ID" });
      }

      // Handle both JSON and multipart/form-data (for PDF uploads)
      let updates: any = {};

      if (req.is('multipart/form-data')) {
        // Parse multipart data
        const bb = busboy({ headers: req.headers });
        const fields: Record<string, string> = {};
        let pdfFile: Buffer | null = null;
        let pdfMimeType: string | null = null;

        await new Promise((resolve, reject) => {
          bb.on('file', (fieldname, file, info) => {
            if (fieldname === 'pdf') {
              const chunks: Buffer[] = [];
              file.on('data', (data) => chunks.push(data));
              file.on('end', () => {
                pdfFile = Buffer.concat(chunks);
                pdfMimeType = info.mimeType;
              });
            }
          });

          bb.on('field', (fieldname, val) => {
            fields[fieldname] = val;
          });

          bb.on('close', resolve);
          bb.on('error', reject);
          
          req.pipe(bb);
        });

        if (fields.heading) updates.heading = fields.heading;
        if (fields.content) updates.content = fields.content;
        if (pdfFile) {
          updates.pdfUrl = `data:${pdfMimeType};base64,${(pdfFile as Buffer).toString('base64')}`;
        }
      } else {
        // JSON request
        if (req.body.heading) updates.heading = req.body.heading;
        if (req.body.content) updates.content = req.body.content;
        if ('isActive' in req.body) updates.isActive = req.body.isActive;
        if (req.body.pdfUrl) updates.pdfUrl = req.body.pdfUrl;
      }

      const notice = await storage.updateNotice(id, updates);
      if (!notice) {
        return res.status(404).json({ message: "Notice not found" });
      }

      res.json(notice);
    } catch (error) {
      res.status(500).json({ message: "Failed to update notice" });
    }
  });

  // Delete notice (admin only)
  app.delete("/api/notices/:id", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const user = await storage.getUser(req.session.userId);
      if (user?.role !== 'admin') {
        return res.status(403).json({ message: "Admin access required" });
      }

      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid notice ID" });
      }

      const deleted = await storage.deleteNotice(id);
      if (!deleted) {
        return res.status(404).json({ message: "Notice not found" });
      }

      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ message: "Failed to delete notice" });
    }
  });

  // ==================== HIGH COURT ROUTES ====================

  // Zod schemas for high court input validation
  const hcTestPaperSchema = z.object({
    title: z.string().min(1, "title is required"),
    type: z.enum(["typing", "pitman", "shorthand"]),
    originalText: z.string().min(1, "originalText is required"),
    duration: z.number().int().positive("duration must be a positive integer"),
    pdfFile: z.string().optional(),
    youtubeLink: z.string().trim().url("youtubeLink must be a valid URL").refine((value) => {
      try {
        const hostname = new URL(value).hostname.toLowerCase();
        return hostname === "youtu.be" || hostname === "youtube.com" || hostname.endsWith(".youtube.com");
      } catch {
        return false;
      }
    }, "youtubeLink must be a YouTube URL").optional(),
  });

  const hcCreateSetSchema = z.object({
    name: z.string().min(1, "name is required"),
    folderId: z.number().int().positive(),
    dateFor: z.string().min(1, "dateFor is required").optional(),
    tests: z.array(hcTestPaperSchema).min(1, "At least one High Court paper is required").max(3, "A High Court folder can contain at most three papers"),
  });

  const hcAttemptSchema = z.object({
    testSetId: z.number().int().positive(),
    testId: z.number().int().positive(),
    typedText: z.string(),
  });

  // First-level High Court folders (regions/courts).
  app.get("/api/high-court/folders", async (req, res) => {
    try {
      if (!req.session.userId) return res.status(401).json({ message: "Unauthorized" });
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser) return res.status(401).json({ message: "Unauthorized" });
      let folders = await storage.getHighCourtFolders();
      if (currentUser.role !== "admin") {
        const enabledSets = await storage.getHighCourtTestSetsPage(5000, 0, true);
        const visibleIds = new Set(enabledSets.map((set) => set.folderId).filter((id): id is number => id !== null));
        folders = folders.filter((folder) => visibleIds.has(folder.id));
      }
      res.json(folders);
    } catch (error) {
      console.error("Error fetching High Court folders:", error);
      res.status(500).json({ message: "Failed to fetch High Court folders" });
    }
  });

  app.post("/api/high-court/folders", async (req, res) => {
    try {
      if (!req.session.userId) return res.status(401).json({ message: "Unauthorized" });
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") return res.status(403).json({ message: "Admin access required" });
      const parsed = z.object({ name: z.string().trim().min(1).max(120) }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: fromZodError(parsed.error).message });
      const existing = (await storage.getHighCourtFolders()).find((folder) => folder.name.toLowerCase() === parsed.data.name.toLowerCase());
      if (existing) return res.status(409).json({ message: "A folder with this name already exists." });
      res.status(201).json(await storage.createHighCourtFolder(parsed.data.name));
    } catch (error) {
      console.error("Error creating High Court folder:", error);
      res.status(500).json({ message: "Failed to create High Court folder" });
    }
  });

  app.patch("/api/high-court/folders/:id", async (req, res) => {
    try {
      if (!req.session.userId) return res.status(401).json({ message: "Unauthorized" });
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") return res.status(403).json({ message: "Admin access required" });
      const id = Number(req.params.id);
      const parsed = z.object({ name: z.string().trim().min(1).max(120) }).safeParse(req.body);
      if (!validateId(id) || !parsed.success) return res.status(400).json({ message: "A valid folder ID and name are required." });
      const existing = (await storage.getHighCourtFolders()).find((folder) => folder.name.toLowerCase() === parsed.data.name.toLowerCase() && folder.id !== id);
      if (existing) return res.status(409).json({ message: "A folder with this name already exists." });
      const folder = await storage.updateHighCourtFolder(id, parsed.data.name);
      if (!folder) return res.status(404).json({ message: "High Court folder not found." });
      res.json(folder);
    } catch (error) {
      console.error("Error renaming High Court folder:", error);
      res.status(500).json({ message: "Failed to rename High Court folder" });
    }
  });

  // Admin: batch-create one test set with its tests atomically
  app.post("/api/high-court/test-sets", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }

      const parsed = hcCreateSetSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: fromZodError(parsed.error).message });
      }

      const { name, folderId, dateFor, tests } = parsed.data;
      if (!(await storage.getHighCourtFolders()).some((folder) => folder.id === folderId)) {
        return res.status(400).json({ message: "Select a valid High Court folder." });
      }
      if (new Set(tests.map((test) => test.type)).size !== tests.length) {
        return res.status(400).json({ message: "Only one paper of each High Court type can be added to a folder." });
      }
      if (tests.some((test) => test.type !== "shorthand" && test.youtubeLink)) {
        return res.status(400).json({ message: "Only the High Court Shorthand paper can have a YouTube link." });
      }
      const pitmanPaper = tests.find((test) => test.type === "pitman");
      if (pitmanPaper && !pitmanPaper.pdfFile) {
        return res.status(400).json({ message: "A Pitman PDF is required when adding the Pitman paper." });
      }
      const result = await storage.createHighCourtTestSetWithTests(
        { name, folderId, dateFor: dateFor || new Date().toISOString().slice(0, 10), isEnabled: true },
        tests.map((t) => ({
          testSetId: 0, // overridden inside transaction
          title: t.title,
          type: t.type,
          originalText: t.originalText,
          duration: t.duration,
          pdfFile: t.pdfFile,
          youtubeLink: t.youtubeLink,
        }))
      );

      res.status(201).json(result);
    } catch (error) {
      console.error("Error creating high court test set:", error);
      res.status(500).json({ message: "Failed to create high court test set" });
    }
  });

  // Student/Admin: list a page of test sets (enabled only for students).
  // The list intentionally excludes full paper text and PDF data. Full paper
  // data is fetched only when a student opens a paper or an admin edits it.
  app.get("/api/high-court/test-sets", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const { limit, offset } = parseHighCourtPage(req, currentUser.role === "admin" ? 50 : 6);
      const rawFolderId = req.query.folderId ? Number(req.query.folderId) : undefined;
      if (rawFolderId !== undefined && !validateId(rawFolderId)) return res.status(400).json({ message: "Invalid folder ID" });
      const page = await storage.getHighCourtTestSetsPage(limit + 1, offset, currentUser.role !== "admin", rawFolderId);
      const hasMore = page.length > limit;
      const sets = page.slice(0, limit);

      // Admins managing exam folders only need each paper's title/duration
      // inline. The PDF and full text are loaded through the single-test
      // endpoint when the admin opens the edit dialog.
      if (currentUser.role === "admin") {
        const withTests = await Promise.all(
          sets.map(async (set) => ({
            ...set,
            tests: await storage.getHighCourtTestSummariesBySet(set.id),
          }))
        );
        return res.json({ items: withTests, hasMore, offset, limit });
      }

      res.json({ items: sets, hasMore, offset, limit });
    } catch (error) {
      console.error("Error fetching high court test sets:", error);
      res.status(500).json({ message: "Failed to fetch high court test sets" });
    }
  });

  app.get("/api/high-court/test-sets/count", async (req, res) => {
    try {
      if (!req.session.userId) return res.status(401).json({ message: "Unauthorized" });
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser) return res.status(401).json({ message: "Unauthorized" });

      const count = await storage.getHighCourtTestSetCount(currentUser.role !== "admin");
      res.json({ count });
    } catch (error) {
      console.error("Error fetching High Court test-set count:", error);
      res.status(500).json({ message: "Failed to fetch High Court test-set count" });
    }
  });

  // Student/Admin: get a single test set with its tests (no text for students)
  app.get("/api/high-court/test-sets/:id", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid test set ID" });
      }

      const testSet = await storage.getHighCourtTestSet(id);
      if (!testSet) {
        return res.status(404).json({ message: "Test set not found" });
      }
      if (currentUser.role !== "admin" && !testSet.isEnabled) {
        return res.status(404).json({ message: "Test set not found" });
      }

      const tests = await storage.getHighCourtTestsBySet(id);

      // Students do not receive originalText or pdfFile until they start a test
      const sanitisedTests =
        currentUser.role === "admin"
          ? tests
          : tests.map(({ originalText: _ot, pdfFile: _pf, ...rest }) => rest);

      res.json({ testSet, tests: sanitisedTests });
    } catch (error) {
      console.error("Error fetching high court test set:", error);
      res.status(500).json({ message: "Failed to fetch high court test set" });
    }
  });

  // Admin: fetch lightweight, authoritative paper IDs/types before editing a
  // folder. This avoids using a cached folder-list summary to decide whether
  // the editor should update an existing paper or add a missing one.
  app.get("/api/high-court/test-sets/:id/paper-summaries", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }

      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid test set ID" });
      }
      const testSet = await storage.getHighCourtTestSet(id);
      if (!testSet) {
        return res.status(404).json({ message: "Test set not found" });
      }

      res.setHeader("Cache-Control", "no-store");
      res.json(await storage.getHighCourtTestSummariesBySet(id));
    } catch (error) {
      console.error("Error fetching High Court paper summaries:", error);
      res.status(500).json({ message: "Failed to fetch High Court paper list" });
    }
  });

  // Admin: rename a test set and/or toggle its enabled state
  app.patch("/api/high-court/test-sets/:id", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }

      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid test set ID" });
      }

      const hcUpdateSetSchema = z.object({
        name: z.string().min(1).optional(),
        folderId: z.number().int().positive().optional(),
        dateFor: z.string().min(1).optional(),
        isEnabled: z.boolean().optional(),
      });
      const parsed = hcUpdateSetSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: fromZodError(parsed.error).message });
      }

      const updated = await storage.updateHighCourtTestSet(id, parsed.data);
      if (!updated) {
        return res.status(404).json({ message: "Test set not found" });
      }

      res.json(updated);
    } catch (error) {
      console.error("Error updating high court test set:", error);
      res.status(500).json({ message: "Failed to update high court test set" });
    }
  });

  // Admin: add one missing paper to an existing High Court folder
  app.post("/api/high-court/test-sets/:id/tests", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }

      const testSetId = parseInt(req.params.id);
      if (!validateId(testSetId)) {
        return res.status(400).json({ message: "Invalid test set ID" });
      }
      const testSet = await storage.getHighCourtTestSet(testSetId);
      if (!testSet) {
        return res.status(404).json({ message: "Test set not found" });
      }

      const parsed = hcTestPaperSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: fromZodError(parsed.error).message });
      }
      const existingTests = await storage.getHighCourtTestsBySet(testSetId);
      if (existingTests.some((test) => test.type === parsed.data.type)) {
        return res.status(409).json({ message: `A ${parsed.data.type} paper already exists in this folder.` });
      }
      if (parsed.data.type !== "shorthand" && parsed.data.youtubeLink) {
        return res.status(400).json({ message: "Only the High Court Shorthand paper can have a YouTube link." });
      }
      if (parsed.data.type === "pitman" && !parsed.data.pdfFile) {
        return res.status(400).json({ message: "A Pitman PDF is required when adding the Pitman paper." });
      }

      const created = await storage.createHighCourtTest({
        testSetId,
        title: parsed.data.title,
        type: parsed.data.type,
        originalText: parsed.data.originalText,
        duration: parsed.data.duration,
        pdfFile: parsed.data.pdfFile,
        youtubeLink: parsed.data.youtubeLink,
      });
      res.status(201).json(created);
    } catch (error) {
      console.error("Error adding high court test:", error);
      res.status(500).json({ message: "Failed to add High Court paper" });
    }
  });

  // Student/Admin: serve an attached High Court PDF inline for preview
  app.get("/api/high-court/tests/:id/pdf", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid test ID" });
      }

      const test = await storage.getHighCourtTest(id);
      if (!test) {
        return res.status(404).json({ message: "Test not found" });
      }
      if (currentUser.role !== "admin") {
        const testSet = await storage.getHighCourtTestSet(test.testSetId);
        if (!testSet || !testSet.isEnabled) {
          return res.status(404).json({ message: "Test not found" });
        }
      }
      if (!test.pdfFile) {
        return res.status(404).json({ message: "PDF not attached" });
      }

      const encodedPdf = test.pdfFile.includes(",")
        ? test.pdfFile.slice(test.pdfFile.indexOf(",") + 1)
        : test.pdfFile;
      const pdfBuffer = Buffer.from(encodedPdf, "base64");

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", "inline");
      res.setHeader("Cache-Control", "no-store");
      return res.send(pdfBuffer);
    } catch (error) {
      console.error("Error serving High Court PDF:", error);
      return res.status(500).json({ message: "Failed to load PDF" });
    }
  });

  // Admin: delete a test set (cascades to its tests and attempts)
  app.delete("/api/high-court/test-sets/:id", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }

      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid test set ID" });
      }

      const existing = await storage.getHighCourtTestSet(id);
      if (!existing) {
        return res.status(404).json({ message: "Test set not found" });
      }

      await storage.deleteHighCourtTestSet(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting high court test set:", error);
      res.status(500).json({ message: "Failed to delete high court test set" });
    }
  });

  // Admin: edit a single paper's title/text/duration/pdf
  app.patch("/api/high-court/tests/:id", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }

      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid test ID" });
      }

      const hcUpdateTestSchema = z.object({
        title: z.string().min(1).optional(),
        originalText: z.string().min(1).optional(),
        duration: z.number().int().positive().optional(),
        pdfFile: z.string().optional(),
        youtubeLink: z.string().trim().url("youtubeLink must be a valid URL").refine((value) => {
          try {
            const hostname = new URL(value).hostname.toLowerCase();
            return hostname === "youtu.be" || hostname === "youtube.com" || hostname.endsWith(".youtube.com");
          } catch {
            return false;
          }
        }, "youtubeLink must be a YouTube URL").nullable().optional(),
      });
      const parsed = hcUpdateTestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: fromZodError(parsed.error).message });
      }

      const existing = await storage.getHighCourtTest(id);
      if (!existing) {
        return res.status(404).json({ message: "Test not found" });
      }
      if (parsed.data.youtubeLink && existing.type !== "shorthand") {
        return res.status(400).json({ message: "Only the High Court Shorthand paper can have a YouTube link." });
      }
      if (existing.type === "pitman" && !existing.pdfFile && !parsed.data.pdfFile) {
        return res.status(400).json({ message: "A Pitman PDF is required before saving this High Court paper." });
      }

      const updated = await storage.updateHighCourtTest(id, parsed.data);
      if (!updated) {
        return res.status(404).json({ message: "Test not found" });
      }

      res.json(updated);
    } catch (error) {
      console.error("Error updating high court test:", error);
      res.status(500).json({ message: "Failed to update high court test" });
    }
  });

  // Student/Admin: get a single test by id (original text exposed – requires auth)
  app.get("/api/high-court/tests/:id", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const id = parseInt(req.params.id);
      if (!validateId(id)) {
        return res.status(400).json({ message: "Invalid test ID" });
      }

      const test = await storage.getHighCourtTest(id);
      if (!test) {
        return res.status(404).json({ message: "Test not found" });
      }

      // Verify the parent set is enabled for students
      if (currentUser.role !== "admin") {
        const testSet = await storage.getHighCourtTestSet(test.testSetId);
        if (!testSet || !testSet.isEnabled) {
          return res.status(404).json({ message: "Test not found" });
        }
      }

      res.json(test);
    } catch (error) {
      console.error("Error fetching high court test:", error);
      res.status(500).json({ message: "Failed to fetch high court test" });
    }
  });

  // Student: submit a high court attempt (server scores it)
  app.post("/api/high-court/attempts", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      // Both students and admins can submit
      if (currentUser.role !== "student" && currentUser.role !== "admin") {
        return res.status(403).json({ message: "Access denied" });
      }

      const parsed = hcAttemptSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: fromZodError(parsed.error).message });
      }

      const { testSetId, testId, typedText } = parsed.data;

      // Validate test set exists and is enabled (students cannot cheat by submitting to disabled sets)
      const testSet = await storage.getHighCourtTestSet(testSetId);
      if (!testSet) {
        return res.status(404).json({ message: "Test set not found" });
      }
      if (!testSet.isEnabled && currentUser.role !== "admin") {
        return res.status(403).json({ message: "Test set is not available" });
      }

      // Validate test belongs to that set
      const test = await storage.getHighCourtTest(testId);
      if (!test || test.testSetId !== testSetId) {
        return res.status(404).json({ message: "Test not found in this test set" });
      }

      // Validate type range
      if (!["typing", "pitman", "shorthand"].includes(test.type)) {
        return res.status(400).json({ message: "Invalid test type" });
      }

      // Server-authoritative scoring
      const scoring = scoreHighCourtTest(
        test.type as "typing" | "pitman" | "shorthand",
        test.originalText,
        typedText
      );

      const attempt = await storage.upsertHighCourtAttempt({
        testSetId,
        testId,
        studentId: currentUser.id,
        studentName: currentUser.name,
        studentDisplayId: currentUser.studentId ?? undefined,
        type: test.type,
        originalText: test.originalText,
        typedText,
        fullMistakes: scoring.fullMistakes,
        halfMistakes: scoring.halfMistakes,
        marks: String(scoring.marks),
        alignmentData: scoring.alignmentData,
      });

      res.status(201).json({
        ...attempt,
        scoring: {
          fullMistakes: scoring.fullMistakes,
          halfMistakes: scoring.halfMistakes,
          marks: scoring.marks,
          alignment: JSON.parse(scoring.alignmentData),
        },
      });
    } catch (error) {
      console.error("Error submitting high court attempt:", error);
      res.status(500).json({ message: "Failed to submit attempt" });
    }
  });

  // Shared: group a set of High Court attempts (one student's or every student's)
  // into one combined result per student per test set.
  function buildGroupedHighCourtResults(
    attempts: HighCourtAttempt[],
    setNameMap: Map<number, string>
  ) {
    const groupMap = new Map<string, {
      testSetId: number;
      studentId: number;
      studentName: string;
      studentDisplayId: string | null;
      attempts: HighCourtAttempt[];
    }>();

    for (const attempt of attempts) {
      const key = `${attempt.testSetId}:${attempt.studentId}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          testSetId: attempt.testSetId,
          studentId: attempt.studentId,
          studentName: attempt.studentName,
          studentDisplayId: attempt.studentDisplayId,
          attempts: [],
        });
      }
      groupMap.get(key)!.attempts.push(attempt);
    }

    return Array.from(groupMap.values()).map((group) => {
      const totalMarks = group.attempts.reduce(
        (sum, a) => sum + parseFloat(String(a.marks)),
        0
      );
      const maxPossible = group.attempts.reduce((sum, a) => {
        if (a.type === "shorthand") return sum + 200;
        return sum + 100;
      }, 0);

      const typedResults: Record<string, {
        marks: number;
        fullMistakes: number;
        halfMistakes: number;
        submittedAt: Date;
        alignment: unknown[];
      }> = {};

      for (const a of group.attempts) {
        let alignment: unknown[] = [];
        try {
          alignment = a.alignmentData ? JSON.parse(a.alignmentData) : [];
        } catch {
          alignment = [];
        }
        typedResults[a.type] = {
          marks: parseFloat(String(a.marks)),
          fullMistakes: a.fullMistakes,
          halfMistakes: a.halfMistakes,
          submittedAt: a.submittedAt,
          alignment,
        };
      }

      const asResult = (type: "typing" | "pitman" | "shorthand") => {
        const value = typedResults[type];
        if (!value) return null;
        return {
          testType: type,
          testTitle: `${type.charAt(0).toUpperCase()}${type.slice(1)} Test`,
          marks: value.marks,
          fullMistakes: value.fullMistakes,
          halfMistakes: value.halfMistakes,
          submittedAt: value.submittedAt,
          alignment: value.alignment,
        };
      };

      return {
        testSetId: group.testSetId,
        testSetName: setNameMap.get(group.testSetId) ?? "Unknown",
        testSetTitle: setNameMap.get(group.testSetId) ?? "Unknown",
        studentId: group.studentId,
        studentName: group.studentName,
        studentDisplayId: group.studentDisplayId,
        totalMarks,
        maxPossible,
        completion: group.attempts.length,
        results: typedResults,
        typing: asResult("typing"),
        pitman: asResult("pitman"),
        shorthand: asResult("shorthand"),
      };
    });
  }

  // Student/Admin: get my high court results grouped by test set
  app.get("/api/high-court/results/me", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const attempts = await storage.getHighCourtAttemptsByStudent(currentUser.id);
      const allSets = await storage.getAllHighCourtTestSets();
      const setNameMap = new Map(allSets.map((s) => [s.id, s.name]));

      const grouped = buildGroupedHighCourtResults(attempts, setNameMap);
      const { limit, offset } = parseHighCourtPage(req, 50);
      res.json({
        items: grouped.slice(offset, offset + limit),
        hasMore: offset + limit < grouped.length,
        offset,
        limit,
      });
    } catch (error) {
      console.error("Error fetching high court results:", error);
      res.status(500).json({ message: "Failed to fetch high court results" });
    }
  });

  app.get("/api/high-court/results/me/count", async (req, res) => {
    try {
      if (!req.session.userId) return res.status(401).json({ message: "Unauthorized" });
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser) return res.status(401).json({ message: "Unauthorized" });

      const count = await storage.getHighCourtGroupedResultCountByStudent(currentUser.id);
      res.json({ count });
    } catch (error) {
      console.error("Error fetching High Court result count:", error);
      res.status(500).json({ message: "Failed to fetch High Court result count" });
    }
  });

  app.get("/api/high-court/results/count", async (req, res) => {
    try {
      if (!req.session.userId) return res.status(401).json({ message: "Unauthorized" });
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }

      const count = await storage.getAllHighCourtGroupedResultCount();
      res.json({ count });
    } catch (error) {
      console.error("Error fetching admin High Court result count:", error);
      res.status(500).json({ message: "Failed to fetch High Court result count" });
    }
  });

  // Admin: get every student's high court results grouped by test set
  app.get("/api/high-court/results", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      const currentUser = await storage.getUser(req.session.userId);
      if (!currentUser || currentUser.role !== "admin") {
        return res.status(403).json({ message: "Admin access required" });
      }

      const attempts = await storage.getAllHighCourtAttempts();
      const allSets = await storage.getAllHighCourtTestSets();
      const setNameMap = new Map(allSets.map((s) => [s.id, s.name]));

      const grouped = buildGroupedHighCourtResults(attempts, setNameMap);
      const { limit, offset } = parseHighCourtPage(req, 50);
      res.json({
        items: grouped.slice(offset, offset + limit),
        hasMore: offset + limit < grouped.length,
        offset,
        limit,
      });
    } catch (error) {
      console.error("Error fetching all high court results:", error);
      res.status(500).json({ message: "Failed to fetch high court results" });
    }
  });

  // ==================== END HIGH COURT ROUTES ====================

  return httpServer;
}

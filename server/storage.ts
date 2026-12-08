import { 
  users, 
  content, 
  results, 
  pdfFolders, 
  pdfResources, 
  testFolders,
  selectedCandidates, 
  galleryImages,
  settings,
  notices,
  highCourtFolders,
  highCourtTestSets,
  highCourtTests,
  highCourtAttempts,
  type User, 
  type AdminUserSummary,
  type InsertUser,
  type Content,
  type InsertContent,
  type Result,
  type InsertResult,
  type PdfFolder,
  type InsertPdfFolder,
  type PdfResource,
  type InsertPdfResource,
  type TestFolder,
  type InsertTestFolder,
  type SelectedCandidate,
  type InsertSelectedCandidate,
  type GalleryImage,
  type InsertGalleryImage,
  type Setting,
  type InsertSetting,
  type Notice,
  type NoticeListItem,
  type InsertNotice,
  type HighCourtTestSet,
  type InsertHighCourtTestSet,
  type HighCourtFolder,
  type HighCourtTest,
  type InsertHighCourtTest,
  type HighCourtAttempt,
  type InsertHighCourtAttempt,
} from "@shared/schema";
import { db } from "./db";
import { eq, and, desc, asc, sql, lt } from "drizzle-orm";

export interface IStorage {
  // User methods
  getUser(id: number): Promise<User | undefined>;
  getUserByMobile(mobile: string): Promise<User | undefined>;
  getUserByMobileAndRole(mobile: string, role: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: number, updates: Partial<InsertUser>): Promise<User | undefined>;
  getAllUsers(role?: string): Promise<User[]>;
  getAdminUserSummaries(role?: string): Promise<AdminUserSummary[]>;
  getNextStudentId(year: string): Promise<string>;
  deleteUser(id: number): Promise<boolean>;
  
  // Content methods
  getContent(id: number): Promise<Content | undefined>;
  getAllContent(type?: string): Promise<Content[]>;
  getEnabledContent(): Promise<Content[]>;
  getContentCounts(enabled?: boolean): Promise<Record<string, number>>;
  getContentByDate(dateFor: string, type?: string): Promise<Content[]>;
  createContent(content: InsertContent): Promise<Content>;
  updateContent(id: number, updates: Partial<InsertContent>): Promise<Content | undefined>;
  deleteContent(id: number): Promise<boolean>;
  toggleContent(id: number): Promise<Content | undefined>;
  toggleContentLightweight(id: number): Promise<{ id: number; isEnabled: boolean } | undefined>;
  
  // Test Folder methods
  getTestFoldersByLanguage(language: string, type?: string, onlyWithContent?: boolean): Promise<TestFolder[]>;
  getLatestTestFoldersByLanguage(language: string, limit?: number, offset?: number, type?: string, onlyWithContent?: boolean): Promise<TestFolder[]>;
  getTestFolder(id: number): Promise<TestFolder | undefined>;
  createTestFolder(folder: InsertTestFolder): Promise<TestFolder>;
  updateTestFolder(id: number, updates: Partial<InsertTestFolder>): Promise<TestFolder | undefined>;
  deleteTestFolder(id: number): Promise<boolean>;
  
  // Results methods
  getResult(id: number): Promise<Result | undefined>;
  getResultsByIds(ids: number[]): Promise<Result[]>;
  getResultsByStudent(studentId: number, contentType?: string): Promise<Result[]>;
  getResultsByContent(contentId: number): Promise<Result[]>;
  getAllResults(): Promise<Result[]>;
  createResult(result: InsertResult): Promise<Result>;
  deleteResult(id: number): Promise<boolean>;
  
  // PDF Folder methods
  getAllPdfFolders(): Promise<PdfFolder[]>;
  getPdfFolder(id: number): Promise<PdfFolder | undefined>;
  createPdfFolder(folder: InsertPdfFolder): Promise<PdfFolder>;
  deletePdfFolder(id: number): Promise<boolean>;
  
  // PDF Resource methods
  getAllPdfResources(): Promise<PdfResource[]>;
  getPdfResource(id: number): Promise<PdfResource | undefined>;
  getPdfResourcesByFolder(folderId: number): Promise<PdfResource[]>;
  createPdfResource(resource: InsertPdfResource): Promise<PdfResource>;
  updatePdfResource(id: number, updates: Partial<InsertPdfResource>): Promise<PdfResource | undefined>;
  deletePdfResource(id: number): Promise<boolean>;
  
  // Results paging + counts
  getResultsPaged(type?: string, studentId?: number, limit?: number, offset?: number): Promise<Result[]>;
  getResultCounts(studentId?: number): Promise<Record<string, number>>;
  
  // Selected Candidates methods
  getAllSelectedCandidates(): Promise<SelectedCandidate[]>;
  getSelectedCandidate(id: number): Promise<SelectedCandidate | undefined>;
  createSelectedCandidate(candidate: InsertSelectedCandidate): Promise<SelectedCandidate>;
  deleteSelectedCandidate(id: number): Promise<boolean>;
  
  // Gallery methods
  getAllGalleryImages(): Promise<GalleryImage[]>;
  getGalleryImagesPaged(limit: number, offset: number): Promise<GalleryImage[]>;
  getFeaturedGalleryImages(): Promise<GalleryImage[]>;
  getGalleryImage(id: number): Promise<GalleryImage | undefined>;
  createGalleryImage(image: InsertGalleryImage): Promise<GalleryImage>;
  deleteGalleryImage(id: number): Promise<boolean>;
  updateGalleryImageOrder(imageIds: number[]): Promise<boolean>;
  
  // Settings methods
  getSetting(key: string): Promise<Setting | undefined>;
  getAllSettings(): Promise<Setting[]>;
  getSettingsWithoutQrCode(): Promise<Setting[]>;
  upsertSetting(setting: InsertSetting): Promise<Setting>;
  
  // Notices methods
  createNotice(notice: InsertNotice): Promise<Notice>;
  getNotice(id: number): Promise<Notice | undefined>;
  getActiveNotices(): Promise<Notice[]>;
  getAllNotices(): Promise<Notice[]>;
  getActiveNoticeSummaries(limit?: number, offset?: number): Promise<NoticeListItem[]>;
  getAllNoticeSummaries(limit?: number, offset?: number): Promise<NoticeListItem[]>;
  getNoticePdf(id: number): Promise<{ pdfUrl: string | null; isActive: boolean } | undefined>;
  updateNotice(id: number, updates: Partial<InsertNotice>): Promise<Notice | undefined>;
  deleteNotice(id: number): Promise<boolean>;

  // High Court methods
  getHighCourtFolders(): Promise<HighCourtFolder[]>;
  createHighCourtFolder(name: string): Promise<HighCourtFolder>;
  updateHighCourtFolder(id: number, name: string): Promise<HighCourtFolder | undefined>;
  createHighCourtTestSetWithTests(set: InsertHighCourtTestSet, tests: InsertHighCourtTest[]): Promise<{ testSet: HighCourtTestSet; tests: HighCourtTest[] }>;
  createHighCourtTest(test: InsertHighCourtTest): Promise<HighCourtTest>;
  getAllHighCourtTestSets(): Promise<HighCourtTestSet[]>;
  getHighCourtTestSetsPage(limit: number, offset: number, onlyEnabled?: boolean, folderId?: number): Promise<HighCourtTestSet[]>;
  getHighCourtTestSetCount(onlyEnabled?: boolean): Promise<number>;
  getHighCourtTestSet(id: number): Promise<HighCourtTestSet | undefined>;
  getHighCourtTestsBySet(testSetId: number): Promise<HighCourtTest[]>;
  getHighCourtTestSummariesBySet(testSetId: number): Promise<Array<Pick<HighCourtTest, "id" | "testSetId" | "title" | "type" | "duration" | "createdAt">>>;
  getHighCourtTest(id: number): Promise<HighCourtTest | undefined>;
  updateHighCourtTestSet(id: number, data: Partial<Pick<HighCourtTestSet, "name" | "dateFor" | "isEnabled" | "folderId">>): Promise<HighCourtTestSet | undefined>;
  deleteHighCourtTestSet(id: number): Promise<void>;
  updateHighCourtTest(id: number, data: Partial<Pick<HighCourtTest, "title" | "originalText" | "duration" | "pdfFile">>): Promise<HighCourtTest | undefined>;
  upsertHighCourtAttempt(attempt: InsertHighCourtAttempt): Promise<HighCourtAttempt>;
  getHighCourtAttemptsByStudent(studentId: number): Promise<HighCourtAttempt[]>;
  getHighCourtGroupedResultCount(studentId?: number): Promise<number>;
  getAllHighCourtAttempts(): Promise<HighCourtAttempt[]>;
}

export class DatabaseStorage implements IStorage {
  // User methods
  async getUser(id: number): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  }

  async getUserByMobile(mobile: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.mobile, mobile));
    return user || undefined;
  }

  async getUserByMobileAndRole(mobile: string, role: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(
      sql`${users.mobile} = ${mobile} AND ${users.role} = ${role}`
    );
    return user || undefined;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    if (!email) return undefined;
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user || undefined;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async updateUser(id: number, updates: Partial<InsertUser>): Promise<User | undefined> {
    const [user] = await db.update(users).set(updates).where(eq(users.id, id)).returning();
    return user || undefined;
  }

  async getAllUsers(role?: string): Promise<User[]> {
    if (role) {
      return await db.select().from(users).where(eq(users.role, role));
    }
    return await db.select().from(users);
  }

  async getAdminUserSummaries(role?: string): Promise<AdminUserSummary[]> {
    const summaryFields = {
      id: users.id,
      name: users.name,
      mobile: users.mobile,
      batch: users.batch,
      studentId: users.studentId,
      role: users.role,
      city: users.city,
      state: users.state,
      isPaymentCompleted: users.isPaymentCompleted,
      accessMonths: users.accessMonths,
      validUntil: users.validUntil,
      createdAt: users.createdAt,
    };

    if (role) {
      return await db.select(summaryFields).from(users).where(eq(users.role, role));
    }
    return await db.select(summaryFields).from(users);
  }

  async getNextStudentId(year: string): Promise<string> {
    // Efficiently fetch only student IDs for the current year (instead of all users)
    const prefix = `PIPS${year}`;
    const likePattern = `${prefix}%`;
    
    const result = await db
      .select({ studentId: users.studentId })
      .from(users)
      .where(sql`${users.studentId} LIKE ${likePattern}`)
      .orderBy(desc(users.studentId))
      .limit(1);
    
    let maxNum = 0;
    if (result.length > 0 && result[0].studentId) {
      const numStr = result[0].studentId.slice(prefix.length);
      const num = parseInt(numStr, 10);
      if (!isNaN(num)) {
        maxNum = num;
      }
    }
    
    return `${prefix}${(maxNum + 1).toString().padStart(4, '0')}`;
  }

  async deleteUser(id: number): Promise<boolean> {
    // First delete all results associated with this user
    await db.delete(results).where(eq(results.studentId, id));
    // Then delete the user
    const result = await db.delete(users).where(eq(users.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  // Content methods
  async getContent(id: number): Promise<Content | undefined> {
    const [item] = await db.select().from(content).where(eq(content.id, id));
    return item || undefined;
  }

  async getContentPdf(id: number): Promise<{ pdfFile: string | null } | undefined> {
    const [item] = await db.select({ pdfFile: content.pdfFile }).from(content).where(eq(content.id, id));
    return item || undefined;
  }

  async getAllContent(type?: string): Promise<Content[]> {
    if (type) {
      return await db.select().from(content).where(eq(content.type, type)).orderBy(desc(content.createdAt));
    }
    return await db.select().from(content).orderBy(desc(content.createdAt));
  }

  async getAllContentList(type?: string): Promise<Omit<Content, 'text' | 'mediaUrl' | 'video60wpm' | 'video80wpm' | 'video100wpm' | 'video120wpm' | 'pdfFile'>[]> {
    const columns = {
      id: content.id,
      title: content.title,
      type: content.type,
      duration: content.duration,
      dateFor: content.dateFor,
      isEnabled: content.isEnabled,
      autoScroll: content.autoScroll,
      language: content.language,
      createdAt: content.createdAt,
      folderId: content.folderId,
    };
    if (type) {
      return await db.select(columns).from(content).where(eq(content.type, type)).orderBy(desc(content.createdAt)) as any;
    }
    return await db.select(columns).from(content).orderBy(desc(content.createdAt)) as any;
  }

  async getEnabledContentList(): Promise<Omit<Content, 'text' | 'mediaUrl' | 'video60wpm' | 'video80wpm' | 'video100wpm' | 'video120wpm' | 'pdfFile'>[]> {
    return await db.select({
      id: content.id,
      title: content.title,
      type: content.type,
      duration: content.duration,
      dateFor: content.dateFor,
      isEnabled: content.isEnabled,
      autoScroll: content.autoScroll,
      language: content.language,
      createdAt: content.createdAt,
      folderId: content.folderId,
    }).from(content).where(eq(content.isEnabled, true)).orderBy(desc(content.dateFor), desc(content.createdAt)) as any;
  }

  async getEnabledContentListPaged(type?: string, language?: string, folderId?: number, limit?: number, offset?: number): Promise<Omit<Content, 'text' | 'mediaUrl' | 'video60wpm' | 'video80wpm' | 'video100wpm' | 'video120wpm' | 'pdfFile'>[]> {
    const columns = {
      id: content.id,
      title: content.title,
      type: content.type,
      duration: content.duration,
      dateFor: content.dateFor,
      isEnabled: content.isEnabled,
      autoScroll: content.autoScroll,
      video60wpm: content.video60wpm,
      video80wpm: content.video80wpm,
      video100wpm: content.video100wpm,
      video120wpm: content.video120wpm,
      language: content.language,
      createdAt: content.createdAt,
      folderId: content.folderId,
    };

    // Build conditions array and apply as a single where clause to satisfy Drizzle's types
    const conditions = [eq(content.isEnabled, true)];
    if (type) conditions.push(eq(content.type, type));
    if (language) conditions.push(eq(content.language, language));
    if (folderId) conditions.push(eq(content.folderId, folderId));

    const whereClause = conditions.length === 1 ? conditions[0] : and(...conditions);

    // Build base query
    let q: any = db.select(columns).from(content).where(whereClause).orderBy(desc(content.dateFor), desc(content.createdAt));

    // Only apply limit/offset when they are finite numbers
    if (Number.isFinite(limit as number)) {
      q = q.limit(Number(limit));
    }
    if (Number.isFinite(offset as number)) {
      q = q.offset(Number(offset));
    }

    return await q as any;
  }

  async getEnabledContent(): Promise<Content[]> {
    return await db.select().from(content).where(eq(content.isEnabled, true)).orderBy(desc(content.createdAt));
  }

  async getResultsPaged(type?: string, studentId?: number, limit?: number, offset?: number): Promise<Result[]> {
    const conditions: any[] = [];
    
    // Ensure type is properly trimmed and normalized
    if (type && typeof type === 'string') {
      const normalizedType = type.trim().toLowerCase();
      conditions.push(eq(results.contentType, normalizedType));
    }
    
    if (typeof studentId === 'number') {
      conditions.push(eq(results.studentId, studentId));
    }

    let q: any = db.select().from(results);
    
    // Apply WHERE clause if conditions exist
    if (conditions.length > 0) {
      const whereClause = conditions.length === 1 ? conditions[0] : and(...conditions);
      q = q.where(whereClause);
    }
    
    // Apply ORDER BY
    q = q.orderBy(desc(results.submittedAt));
    
    // Apply LIMIT and OFFSET
    if (Number.isFinite(limit as number)) {
      q = q.limit(Number(limit));
    }
    if (Number.isFinite(offset as number)) {
      q = q.offset(Number(offset));
    }

    return await q;
  }

  async getResultCounts(studentId?: number): Promise<Record<string, number>> {
    const conditions: any[] = [];
    if (typeof studentId === 'number') {
      conditions.push(eq(results.studentId, studentId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Single query with GROUP BY instead of multiple queries
    const [countResults, highCourtCount] = await Promise.all([
      db
        .select({
          contentType: results.contentType,
          cnt: sql<number>`count(*)`.as('cnt')
        })
        .from(results)
        .where(whereClause)
        .groupBy(results.contentType),
      this.getHighCourtGroupedResultCount(studentId),
    ]);

    // Convert to the expected format
    const resultObj: Record<string, number> = { typing: 0, shorthand: 0 };
    for (const row of countResults) {
      resultObj[row.contentType] = Number(row.cnt);
    }
    resultObj.highCourt = highCourtCount;

    return resultObj;
  }

  async getContentCounts(enabled?: boolean): Promise<Record<string, number>> {
    const conditions: any[] = [];
    if (typeof enabled === 'boolean') {
      conditions.push(eq(content.isEnabled, !!enabled));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Single query with GROUP BY instead of multiple queries
    const countResults = await db
      .select({
        type: content.type,
        cnt: sql<number>`count(*)`.as('cnt')
      })
      .from(content)
      .where(whereClause)
      .groupBy(content.type);

    // Convert to the expected format
    const result: Record<string, number> = { typing: 0, shorthand: 0 };
    for (const row of countResults) {
      result[row.type] = Number(row.cnt);
    }

    return result;
  }

  async getContentByDate(dateFor: string, type?: string): Promise<Content[]> {
    if (type) {
      return await db.select().from(content).where(and(eq(content.dateFor, dateFor), eq(content.type, type)));
    }
    return await db.select().from(content).where(eq(content.dateFor, dateFor));
  }

  async createContent(insertContent: InsertContent): Promise<Content> {
    const [item] = await db.insert(content).values({ ...insertContent, isEnabled: false }).returning();
    return item;
  }

  async updateContent(id: number, updates: Partial<InsertContent>): Promise<Content | undefined> {
    const [item] = await db.update(content).set(updates).where(eq(content.id, id)).returning();
    return item || undefined;
  }

  async deleteContent(id: number): Promise<boolean> {
    // Delete only the test/content - intentionally preserve associated results
    // Results remain in the database even after test is deleted
    const result = await db.delete(content).where(eq(content.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  async toggleContent(id: number): Promise<Content | undefined> {
    const [item] = await db.select().from(content).where(eq(content.id, id));
    if (!item) return undefined;
    
    const [updated] = await db.update(content)
      .set({ isEnabled: !item.isEnabled })
      .where(eq(content.id, id))
      .returning();
    return updated || undefined;
  }

  // Lightweight toggle - only returns id and isEnabled (no text/audio fields)
  async toggleContentLightweight(id: number): Promise<{ id: number; isEnabled: boolean } | undefined> {
    const [item] = await db.select({ id: content.id, isEnabled: content.isEnabled })
      .from(content)
      .where(eq(content.id, id));
    if (!item) return undefined;
    
    const [updated] = await db.update(content)
      .set({ isEnabled: !item.isEnabled })
      .where(eq(content.id, id))
      .returning({ id: content.id, isEnabled: content.isEnabled });
    return updated || undefined;
  }

  // Test Folder methods
  async getTestFoldersByLanguage(language: string, type?: string): Promise<TestFolder[]> {
    // Get all folders for the language and type
    const conditions = [eq(testFolders.language, language)];
    if (type) {
      conditions.push(eq(testFolders.type, type));
    }
    
    const folders = await db
      .select()
      .from(testFolders)
      .where(and(...conditions))
      .orderBy(asc(testFolders.name));
    
    return folders;
  }

  async getLatestTestFoldersByLanguage(language: string, limit: number = 6, offset: number = 0, type?: string, onlyWithContent: boolean = false): Promise<TestFolder[]> {
    // Get folders ordered by creation date
    const conditions = [eq(testFolders.language, language)];
    if (type) {
      conditions.push(eq(testFolders.type, type));
    }
    
    const folders = await db
      .select()
      .from(testFolders)
      .where(and(...conditions))
      .orderBy(desc(testFolders.createdAt));
    
    // If onlyWithContent is true, filter to only folders with enabled content using a single query
    let result = folders;
    if (onlyWithContent) {
      // Get all folder IDs that have enabled content of matching type in a single query
      const folderIdsWithContent = await db
        .select({ 
          folderId: content.folderId,
          folderType: testFolders.type 
        })
        .from(content)
        .innerJoin(testFolders, eq(content.folderId, testFolders.id))
        .where(and(
          eq(content.isEnabled, true),
          eq(content.type, testFolders.type), // Ensure content type matches folder type
          sql`${content.folderId} IS NOT NULL`
        ))
        .groupBy(content.folderId, testFolders.type);
      
      const folderIdSet = new Set(folderIdsWithContent.map(row => row.folderId));
      
      // Filter folders to only those with enabled content of matching type
      result = folders.filter(folder => folderIdSet.has(folder.id));
    }
    
    // Apply pagination
    return result.slice(offset, offset + limit);
  }

  async getTestFolder(id: number): Promise<TestFolder | undefined> {
    const [folder] = await db.select().from(testFolders).where(eq(testFolders.id, id));
    return folder || undefined;
  }

  async createTestFolder(folder: InsertTestFolder): Promise<TestFolder> {
    const [item] = await db.insert(testFolders).values(folder).returning();
    return item;
  }

  async updateTestFolder(id: number, updates: Partial<InsertTestFolder>): Promise<TestFolder | undefined> {
    const [item] = await db.update(testFolders).set(updates).where(eq(testFolders.id, id)).returning();
    return item || undefined;
  }

  async deleteTestFolder(id: number): Promise<boolean> {
    // Set folderId to null for all content in this folder
    await db.update(content).set({ folderId: null }).where(eq(content.folderId, id));
    // Delete the folder
    const result = await db.delete(testFolders).where(eq(testFolders.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  // Results methods
  async getResult(id: number): Promise<Result | undefined> {
    const [result] = await db.select().from(results).where(eq(results.id, id));
    return result || undefined;
  }

  async getResultsByIds(ids: number[]): Promise<Result[]> {
    if (!ids || ids.length === 0) return [];
    // Ensure all ids are numbers
    const numericIds = ids.map((i) => Number(i)).filter((i) => Number.isFinite(i));
    if (numericIds.length === 0) return [];

    // Single query with IN clause, then sort to maintain input order
    const queryResults = await db
      .select()
      .from(results)
      .where(sql`${results.id} IN (${sql.join(numericIds, sql`, `)})`);

    // Sort results to maintain the order of input IDs
    const idOrder = new Map(numericIds.map((id, index) => [id, index]));
    return queryResults.sort((a: Result, b: Result) => idOrder.get(a.id)! - idOrder.get(b.id)!);
  }

  async getResultsByStudent(studentId: number, contentType?: string): Promise<Result[]> {
    if (contentType) {
      return await db.select().from(results).where(and(eq(results.studentId, studentId), eq(results.contentType, contentType))).orderBy(desc(results.submittedAt));
    }
    return await db.select().from(results).where(eq(results.studentId, studentId)).orderBy(desc(results.submittedAt));
  }

  async getResultsByContent(contentId: number): Promise<Result[]> {
    return await db.select().from(results).where(eq(results.contentId, contentId)).orderBy(desc(results.submittedAt));
  }

  async getAllResults(): Promise<Result[]> {
    return await db.select().from(results).orderBy(desc(results.submittedAt));
  }

  async createResult(insertResult: InsertResult): Promise<Result> {
    const [result] = await db.insert(results).values(insertResult).returning();
    return result;
  }

  async deleteResult(id: number): Promise<boolean> {
    const result = await db.delete(results).where(eq(results.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  // PDF Folder methods
  async getAllPdfFolders(): Promise<PdfFolder[]> {
    return await db.select().from(pdfFolders).orderBy(desc(pdfFolders.createdAt));
  }

  async getPdfFolder(id: number): Promise<PdfFolder | undefined> {
    const [folder] = await db.select().from(pdfFolders).where(eq(pdfFolders.id, id));
    return folder || undefined;
  }

  async createPdfFolder(folder: InsertPdfFolder): Promise<PdfFolder> {
    const [created] = await db.insert(pdfFolders).values(folder).returning();
    return created;
  }

  async deletePdfFolder(id: number): Promise<boolean> {
    // First delete all resources in this folder (due to foreign key constraint)
    await db.delete(pdfResources).where(eq(pdfResources.folderId, id));
    // Then delete the folder
    const result = await db.delete(pdfFolders).where(eq(pdfFolders.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  // PDF Resource methods
  async getAllPdfResources(): Promise<PdfResource[]> {
    return await db.select().from(pdfResources).orderBy(desc(pdfResources.createdAt));
  }

  async getPdfResource(id: number): Promise<PdfResource | undefined> {
    const [resource] = await db.select().from(pdfResources).where(eq(pdfResources.id, id));
    return resource || undefined;
  }

  async getPdfResourcesByFolder(folderId: number): Promise<PdfResource[]> {
    return await db.select().from(pdfResources).where(eq(pdfResources.folderId, folderId)).orderBy(desc(pdfResources.createdAt));
  }

  async createPdfResource(resource: InsertPdfResource): Promise<PdfResource> {
    const [created] = await db.insert(pdfResources).values(resource).returning();
    return created;
  }

  async updatePdfResource(id: number, updates: Partial<InsertPdfResource>): Promise<PdfResource | undefined> {
    const [resource] = await db.update(pdfResources).set(updates).where(eq(pdfResources.id, id)).returning();
    return resource || undefined;
  }

  async deletePdfResource(id: number): Promise<boolean> {
    const result = await db.delete(pdfResources).where(eq(pdfResources.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  

  // Selected Candidates methods
  async getAllSelectedCandidates(): Promise<SelectedCandidate[]> {
    return await db.select().from(selectedCandidates).orderBy(desc(selectedCandidates.createdAt));
  }

  async getSelectedCandidate(id: number): Promise<SelectedCandidate | undefined> {
    const [candidate] = await db.select().from(selectedCandidates).where(eq(selectedCandidates.id, id));
    return candidate || undefined;
  }

  async createSelectedCandidate(candidate: InsertSelectedCandidate): Promise<SelectedCandidate> {
    const [created] = await db.insert(selectedCandidates).values(candidate).returning();
    return created;
  }

  async deleteSelectedCandidate(id: number): Promise<boolean> {
    const result = await db.delete(selectedCandidates).where(eq(selectedCandidates.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  // Gallery methods
  async getAllGalleryImages(): Promise<GalleryImage[]> {
    return await db.select().from(galleryImages).orderBy(desc(galleryImages.createdAt));
  }

  async getGalleryImagesPaged(limit: number, offset: number): Promise<GalleryImage[]> {
    return await db.select().from(galleryImages).orderBy(desc(galleryImages.createdAt)).limit(limit).offset(offset);
  }

  async getFeaturedGalleryImages(): Promise<GalleryImage[]> {
    // Get first 10 featured images sorted by order (ascending), limit to 10
    const images = await db.select().from(galleryImages).where(lt(galleryImages.order, 10)).orderBy(asc(galleryImages.order)).limit(10);
    console.log('Database query result - featured images:', {
      count: images.length,
      images: images.map((img: any) => ({ id: img.id, order: img.order, hasUrl: !!img.url }))
    });
    return images;
  }

  async getGalleryImage(id: number): Promise<GalleryImage | undefined> {
    const [image] = await db.select().from(galleryImages).where(eq(galleryImages.id, id));
    return image || undefined;
  }

  async createGalleryImage(image: InsertGalleryImage): Promise<GalleryImage> {
    const [created] = await db.insert(galleryImages).values(image).returning();
    return created;
  }

  async deleteGalleryImage(id: number): Promise<boolean> {
    const result = await db.delete(galleryImages).where(eq(galleryImages.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  async updateGalleryImageOrder(imageIds: number[]): Promise<boolean> {
    console.log('Updating gallery image order for IDs:', imageIds);
    
    // Reset all images to order 999 first
    await db.update(galleryImages).set({ order: 999 });
    
    // Update specified images with their new order (0-9 for first 10 selections)
    for (let i = 0; i < Math.min(imageIds.length, 10); i++) {
      const imageId = imageIds[i];
      console.log(`Setting image ${imageId} to order ${i}`);
      await db.update(galleryImages).set({ order: i }).where(eq(galleryImages.id, imageId));
    }
    
    // Verify the update
    const updated = await db.select().from(galleryImages).where(lt(galleryImages.order, 10)).orderBy(asc(galleryImages.order));
    console.log('Featured images after update:', {
      count: updated.length,
      images: updated.map((img: any) => ({ id: img.id, order: img.order, hasUrl: !!img.url }))
    });
    
    return true;
  }

  // Settings methods
  async getSetting(key: string): Promise<Setting | undefined> {
    const [setting] = await db.select().from(settings).where(eq(settings.key, key));
    return setting || undefined;
  }

  async getAllSettings(): Promise<Setting[]> {
    return await db.select().from(settings);
  }

  async getSettingsWithoutQrCode(): Promise<Setting[]> {
    return await db.select().from(settings).where(sql`${settings.key} <> 'qrCodeUrl'`);
  }

  async upsertSetting(insertSetting: InsertSetting): Promise<Setting> {
    const existing = await this.getSetting(insertSetting.key);
    
    if (existing) {
      const [updated] = await db.update(settings)
        .set({ value: insertSetting.value, updatedAt: new Date() })
        .where(eq(settings.key, insertSetting.key))
        .returning();
      return updated;
    } else {
      try {
        const [created] = await db.insert(settings).values(insertSetting).returning();
        return created;
      } catch (error: any) {
        // Handle race condition - if another request inserted the same key, update instead
        if (error?.code === '23505') {
          const [updated] = await db.update(settings)
            .set({ value: insertSetting.value, updatedAt: new Date() })
            .where(eq(settings.key, insertSetting.key))
            .returning();
          return updated;
        }
        throw error;
      }
    }
  }

  // Notices methods
  async createNotice(notice: InsertNotice): Promise<Notice> {
    const [created] = await db.insert(notices).values(notice).returning();
    return created;
  }

  async getNotice(id: number): Promise<Notice | undefined> {
    const [notice] = await db.select().from(notices).where(eq(notices.id, id));
    return notice || undefined;
  }

  async getActiveNotices(limit?: number, offset?: number): Promise<Notice[]> {
    let q: any = db.select().from(notices).where(eq(notices.isActive, true)).orderBy(desc(notices.createdAt));
    if (typeof limit === 'number') q = q.limit(limit);
    if (typeof offset === 'number') q = q.offset(offset);
    return await q;
  }

  async getAllNotices(limit?: number, offset?: number): Promise<Notice[]> {
    let q: any = db.select().from(notices).orderBy(desc(notices.createdAt));
    if (typeof limit === 'number') q = q.limit(limit);
    if (typeof offset === 'number') q = q.offset(offset);
    return await q;
  }

  async getActiveNoticeSummaries(limit?: number, offset?: number): Promise<NoticeListItem[]> {
    let q: any = db.select({
      id: notices.id,
      heading: notices.heading,
      content: notices.content,
      isActive: notices.isActive,
      createdAt: notices.createdAt,
      updatedAt: notices.updatedAt,
      hasPdf: sql<boolean>`(${notices.pdfUrl} IS NOT NULL AND ${notices.pdfUrl} <> '')`,
    }).from(notices).where(eq(notices.isActive, true)).orderBy(desc(notices.createdAt));
    if (typeof limit === 'number') q = q.limit(limit);
    if (typeof offset === 'number') q = q.offset(offset);
    return await q;
  }

  async getAllNoticeSummaries(limit?: number, offset?: number): Promise<NoticeListItem[]> {
    let q: any = db.select({
      id: notices.id,
      heading: notices.heading,
      content: notices.content,
      isActive: notices.isActive,
      createdAt: notices.createdAt,
      updatedAt: notices.updatedAt,
      hasPdf: sql<boolean>`(${notices.pdfUrl} IS NOT NULL AND ${notices.pdfUrl} <> '')`,
    }).from(notices).orderBy(desc(notices.createdAt));
    if (typeof limit === 'number') q = q.limit(limit);
    if (typeof offset === 'number') q = q.offset(offset);
    return await q;
  }

  async getNoticePdf(id: number): Promise<{ pdfUrl: string | null; isActive: boolean } | undefined> {
    const [notice] = await db.select({
      pdfUrl: notices.pdfUrl,
      isActive: notices.isActive,
    }).from(notices).where(eq(notices.id, id));
    return notice || undefined;
  }

  async updateNotice(id: number, updates: Partial<InsertNotice>): Promise<Notice | undefined> {
    const [updated] = await db.update(notices)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(notices.id, id))
      .returning();
    return updated || undefined;
  }

  async deleteNotice(id: number): Promise<boolean> {
    const result = await db.delete(notices).where(eq(notices.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  // ==================== HIGH COURT METHODS ====================

  async getHighCourtFolders(): Promise<HighCourtFolder[]> {
    return db.select().from(highCourtFolders).orderBy(asc(highCourtFolders.name));
  }

  async createHighCourtFolder(name: string): Promise<HighCourtFolder> {
    const [folder] = await db.insert(highCourtFolders).values({ name }).returning();
    return folder;
  }

  async updateHighCourtFolder(id: number, name: string): Promise<HighCourtFolder | undefined> {
    const [folder] = await db.update(highCourtFolders).set({ name }).where(eq(highCourtFolders.id, id)).returning();
    return folder || undefined;
  }

  async createHighCourtTestSetWithTests(
    set: InsertHighCourtTestSet,
    tests: InsertHighCourtTest[]
  ): Promise<{ testSet: HighCourtTestSet; tests: HighCourtTest[] }> {
    return await db.transaction(async (tx) => {
      const [testSet] = await tx
        .insert(highCourtTestSets)
        .values({ ...set, isEnabled: true })
        .returning();

      const createdTests: HighCourtTest[] = [];
      for (const t of tests) {
        const [created] = await tx
          .insert(highCourtTests)
          .values({ ...t, testSetId: testSet.id })
          .returning();
        createdTests.push(created);
      }

      return { testSet, tests: createdTests };
    });
  }

  async createHighCourtTest(test: InsertHighCourtTest): Promise<HighCourtTest> {
    const [created] = await db.insert(highCourtTests).values(test).returning();
    return created;
  }

  async getAllHighCourtTestSets(): Promise<HighCourtTestSet[]> {
    return await db
      .select()
      .from(highCourtTestSets)
      .orderBy(desc(highCourtTestSets.dateFor), desc(highCourtTestSets.createdAt));
  }

  async getHighCourtTestSetsPage(limit: number, offset: number, onlyEnabled = false, folderId?: number): Promise<HighCourtTestSet[]> {
    const conditions = [
      onlyEnabled ? eq(highCourtTestSets.isEnabled, true) : undefined,
      folderId ? eq(highCourtTestSets.folderId, folderId) : undefined,
    ].filter((condition): condition is NonNullable<typeof condition> => Boolean(condition));
    let query: any = db
      .select()
      .from(highCourtTestSets)
      .orderBy(desc(highCourtTestSets.dateFor), desc(highCourtTestSets.createdAt))
      .limit(limit)
      .offset(offset);
    if (conditions.length) query = db
      .select()
      .from(highCourtTestSets)
      .where(and(...conditions))
      .orderBy(desc(highCourtTestSets.dateFor), desc(highCourtTestSets.createdAt))
      .limit(limit)
      .offset(offset);
    return await query;
  }

  async getHighCourtTestSetCount(onlyEnabled = false): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(highCourtTestSets)
      .where(onlyEnabled ? eq(highCourtTestSets.isEnabled, true) : undefined);
    return Number(row?.count ?? 0);
  }

  async getHighCourtTestSet(id: number): Promise<HighCourtTestSet | undefined> {
    const [row] = await db
      .select()
      .from(highCourtTestSets)
      .where(eq(highCourtTestSets.id, id));
    return row || undefined;
  }

  async getHighCourtTestsBySet(testSetId: number): Promise<HighCourtTest[]> {
    return await db
      .select()
      .from(highCourtTests)
      .where(eq(highCourtTests.testSetId, testSetId))
      .orderBy(asc(highCourtTests.id));
  }

  async getHighCourtTestSummariesBySet(testSetId: number): Promise<Array<Pick<HighCourtTest, "id" | "testSetId" | "title" | "type" | "duration" | "createdAt">>> {
    return await db
      .select({
        id: highCourtTests.id,
        testSetId: highCourtTests.testSetId,
        title: highCourtTests.title,
        type: highCourtTests.type,
        duration: highCourtTests.duration,
        createdAt: highCourtTests.createdAt,
      })
      .from(highCourtTests)
      .where(eq(highCourtTests.testSetId, testSetId))
      .orderBy(asc(highCourtTests.id));
  }

  async getHighCourtTest(id: number): Promise<HighCourtTest | undefined> {
    const [row] = await db
      .select()
      .from(highCourtTests)
      .where(eq(highCourtTests.id, id));
    return row || undefined;
  }

  async upsertHighCourtAttempt(attempt: InsertHighCourtAttempt): Promise<HighCourtAttempt> {
    // Check for existing attempt for this student+test
    const [existing] = await db
      .select({ id: highCourtAttempts.id })
      .from(highCourtAttempts)
      .where(
        and(
          eq(highCourtAttempts.studentId, attempt.studentId),
          eq(highCourtAttempts.testId, attempt.testId)
        )
      );

    if (existing) {
      const [updated] = await db
        .update(highCourtAttempts)
        .set({ ...attempt, submittedAt: new Date() })
        .where(eq(highCourtAttempts.id, existing.id))
        .returning();
      return updated;
    } else {
      const [created] = await db
        .insert(highCourtAttempts)
        .values(attempt)
        .returning();
      return created;
    }
  }

  async getHighCourtAttemptsByStudent(studentId: number): Promise<HighCourtAttempt[]> {
    return await db
      .select()
      .from(highCourtAttempts)
      .where(eq(highCourtAttempts.studentId, studentId))
      .orderBy(desc(highCourtAttempts.submittedAt));
  }

  async getHighCourtGroupedResultCount(studentId?: number): Promise<number> {
    const [row] = typeof studentId === "number"
      ? await db
          .select({
            count: sql<number>`count(distinct ${highCourtAttempts.testSetId})`,
          })
          .from(highCourtAttempts)
          .where(eq(highCourtAttempts.studentId, studentId))
      : await db
          .select({
            count: sql<number>`count(distinct (${highCourtAttempts.studentId}, ${highCourtAttempts.testSetId}))`,
          })
          .from(highCourtAttempts);
    return Number(row?.count ?? 0);
  }

  async getAllHighCourtAttempts(): Promise<HighCourtAttempt[]> {
    return await db
      .select()
      .from(highCourtAttempts)
      .orderBy(desc(highCourtAttempts.submittedAt));
  }

  async updateHighCourtTestSet(
    id: number,
    data: Partial<Pick<HighCourtTestSet, "name" | "dateFor" | "isEnabled" | "folderId">>
  ): Promise<HighCourtTestSet | undefined> {
    const [updated] = await db
      .update(highCourtTestSets)
      .set(data)
      .where(eq(highCourtTestSets.id, id))
      .returning();
    return updated || undefined;
  }

  async deleteHighCourtTestSet(id: number): Promise<void> {
    await db.delete(highCourtTestSets).where(eq(highCourtTestSets.id, id));
  }

  async updateHighCourtTest(
    id: number,
    data: Partial<Pick<HighCourtTest, "title" | "originalText" | "duration" | "pdfFile">>
  ): Promise<HighCourtTest | undefined> {
    const [updated] = await db
      .update(highCourtTests)
      .set(data)
      .where(eq(highCourtTests.id, id))
      .returning();
    return updated || undefined;
  }
}

export const storage = new DatabaseStorage();

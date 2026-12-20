import { useState, useRef, useEffect } from "react";
import DOMPurify from "dompurify";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Bold,
  Italic,
  Underline,
  Type,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  Maximize2,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, stripShorthandHtmlForMetrics } from "@/lib/utils";

interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  label?: string;
  fontClass?: string;
  showWordCount?: boolean;
  fillHeight?: boolean;
  fontSize?: number;
  onFontSizeChange?: (fontSize: number) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLDivElement>) => void;
  disabled?: boolean;
  spellCheck?: boolean;
  editorId?: string;
  insertTabOnTab?: boolean;
  persistEditorStyles?: boolean;
  defaultTextAlignment?: "left" | "center" | "right" | "justify";
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = "Enter text here...",
  className,
  label,
  fontClass = "",
  showWordCount = true,
  fillHeight = false,
  fontSize: controlledFontSize,
  onFontSizeChange,
  onKeyDown: customOnKeyDown,
  onPaste: customOnPaste,
  disabled = false,
  spellCheck,
  editorId,
  insertTabOnTab = false,
  persistEditorStyles = false,
  defaultTextAlignment,
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const savedSelectionRef = useRef<Range | null>(null);
  const isEditingRef = useRef(false);
  // Font size is stored as the literal pixel value ("12", "14", "18", ...)
  // and applied directly to the editor element via inline CSS. We deliberately
  // do NOT use document.execCommand("fontSize", ...) here because that command
  // (a) only affects the current selection / next typed character rather than
  // the whole editor, and (b) wraps content in deprecated <font size="N">
  // tags using the 1-7 legacy scale that doesn't match real pixel sizes.
  const [fontSize, setFontSize] = useState("16");
  const [lineSpacing, setLineSpacing] = useState("1.5");
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    alignLeft: false,
    alignCenter: false,
    alignRight: false,
    alignJustify: false,
  });

  useEffect(() => {
    if (controlledFontSize !== undefined) {
      setFontSize(String(controlledFontSize));
    }
  }, [controlledFontSize]);

  // Initialize editor content from value prop. Use a ref-based isEditing flag
  // so we never overwrite the DOM mid-typing (state version had a race condition
  // with React's batched re-renders that wiped the caret on every keystroke).
  useEffect(() => {
    if (editorRef.current && !isEditingRef.current) {
      let editorHtml = value || "";
      let persistedTextAlignment = "";
      if (persistEditorStyles && editorHtml) {
        const wrapper = document.createElement("div");
        wrapper.innerHTML = editorHtml;
        const persistedRoot = wrapper.firstElementChild as HTMLElement | null;
        if (persistedRoot?.dataset.shorthandEditorRoot === "true") {
          const storedFontSize = persistedRoot.style.fontSize;
          const storedLineSpacing = persistedRoot.style.lineHeight;
          persistedTextAlignment = persistedRoot.style.textAlign;
          if (storedFontSize) setFontSize(storedFontSize.replace(/px$/, ""));
          if (storedLineSpacing) setLineSpacing(storedLineSpacing);
          editorHtml = persistedRoot.innerHTML;
        }
      }
      if (editorRef.current.innerHTML !== editorHtml) {
        editorRef.current.innerHTML = editorHtml;
      }
      editorRef.current.style.textAlign = persistedTextAlignment || defaultTextAlignment || "";
    }
  }, [value, persistEditorStyles, defaultTextAlignment]);

  const updateActiveFormats = () => {
    // Only query when our editor actually owns the selection — otherwise we'd
    // report formats from some other contenteditable on the page.
    if (!editorRef.current) return;
    const sel = window.getSelection();
    const inEditor =
      sel && sel.rangeCount > 0 && editorRef.current.contains(sel.anchorNode);
    if (!inEditor && document.activeElement !== editorRef.current) return;
    const anchorElement = sel?.anchorNode instanceof HTMLElement
      ? sel.anchorNode
      : sel?.anchorNode?.parentElement;
    const currentAlignment = anchorElement
      ? window.getComputedStyle(anchorElement).textAlign
      : window.getComputedStyle(editorRef.current).textAlign;
    setActiveFormats({
      bold: document.queryCommandState("bold"),
      italic: document.queryCommandState("italic"),
      underline: document.queryCommandState("underline"),
      alignLeft: document.queryCommandState("justifyLeft") || currentAlignment === "left",
      alignCenter: document.queryCommandState("justifyCenter") || currentAlignment === "center",
      alignRight: document.queryCommandState("justifyRight") || currentAlignment === "right",
      alignJustify: document.queryCommandState("justifyFull") || currentAlignment === "justify",
    });
  };

  // Live-update toolbar state on caret movement (arrow keys, mouse, etc.)
  useEffect(() => {
    const handler = () => {
      const sel = window.getSelection();
      if (sel && editorRef.current && editorRef.current.contains(sel.anchorNode)) {
        savedSelectionRef.current = sel.getRangeAt(0).cloneRange();
        updateActiveFormats();
      }
    };
    document.addEventListener("selectionchange", handler);
    return () => document.removeEventListener("selectionchange", handler);
  }, []);

  const rememberSelection = () => {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && editorRef.current?.contains(selection.anchorNode)) {
      savedSelectionRef.current = selection.getRangeAt(0).cloneRange();
    }
  };

  /** Place a collapsed caret at the end of the editor if the selection is
   *  outside it. Needed when user clicks a formatting button before ever
   *  clicking into the editor. */
  const ensureCaretInEditor = () => {
    if (!editorRef.current) return;
    const sel = window.getSelection();
    const hasRangeInEditor =
      sel && sel.rangeCount > 0 && editorRef.current.contains(sel.anchorNode);
    if (hasRangeInEditor) {
      rememberSelection();
      return;
    }
    editorRef.current.focus();
    const savedRange = savedSelectionRef.current;
    if (savedRange && editorRef.current.contains(savedRange.commonAncestorContainer)) {
      const restoredSelection = window.getSelection();
      restoredSelection?.removeAllRanges();
      restoredSelection?.addRange(savedRange);
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(editorRef.current);
    range.collapse(false);
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(range);
    rememberSelection();
  };

  const syncEditorValue = (styleOverride?: { fontSize?: string; lineSpacing?: string }) => {
    if (!editorRef.current) return;
    isEditingRef.current = true;
    const innerHtml = editorRef.current.innerHTML;
    const serializedFontSize = styleOverride?.fontSize ?? fontSize;
    const serializedLineSpacing = styleOverride?.lineSpacing ?? lineSpacing;
    const serializedTextAlignment = editorRef.current.style.textAlign || defaultTextAlignment;
    const valueToSave = persistEditorStyles
      ? `<div data-shorthand-editor-root="true" style="font-size:${serializedFontSize}px;line-height:${serializedLineSpacing}${serializedTextAlignment ? `;text-align:${serializedTextAlignment}` : ""}">${innerHtml}</div>`
      : innerHtml;
    onChange(valueToSave);
    queueMicrotask(() => {
      isEditingRef.current = false;
    });
  };

  const execCommand = (command: string, value?: string) => {
    if (disabled || !editorRef.current) return;
    ensureCaretInEditor();
    // Run synchronously — any setTimeout/focus reshuffle here breaks the
    // "click bold then type" Word-style behavior because the browser loses
    // the pending format mode that execCommand sets on a collapsed caret.
    document.execCommand(command, false, value);
    rememberSelection();
    syncEditorValue();
    updateActiveFormats();
  };

  const handleInput = () => {
    if (!editorRef.current) return;
    syncEditorValue();
    rememberSelection();
    updateActiveFormats();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (customOnKeyDown) {
      customOnKeyDown(e);
      if (e.defaultPrevented) return;
    }
    if (insertTabOnTab && e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      document.execCommand("insertText", false, "\t");
      syncEditorValue();
      rememberSelection();
    } else if ((e.ctrlKey || e.metaKey) && e.key === "z") {
      e.preventDefault();
      document.execCommand("undo");
      syncEditorValue();
      rememberSelection();
      updateActiveFormats();
    } else if (
      (e.ctrlKey || e.metaKey) &&
      (e.key === "y" || (e.shiftKey && e.key === "z"))
    ) {
      e.preventDefault();
      document.execCommand("redo");
      syncEditorValue();
      rememberSelection();
      updateActiveFormats();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (customOnPaste) {
      customOnPaste(e);
      if (e.defaultPrevented) return;
    }

    // Word's HTML clipboard can contain literal source newlines between text
    // fragments. With shorthand's pre-wrap styling those become visible hard
    // line breaks and split lines that should wrap and justify naturally.
    // Keep semantic blocks, <br> elements, tabs, spaces, and inline formatting.
    if (persistEditorStyles) {
      const clipboardHtml = e.clipboardData.getData("text/html");
      if (!clipboardHtml) return;

      e.preventDefault();
      const fragment = document.createElement("div");
      fragment.innerHTML = DOMPurify.sanitize(clipboardHtml);
      const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        node.nodeValue = node.nodeValue?.replace(/\r\n?|\n/g, " ") ?? "";
        node = walker.nextNode();
      }

      document.execCommand("insertHTML", false, fragment.innerHTML);
      syncEditorValue();
      rememberSelection();
      updateActiveFormats();
    }
  };

  const handleFontSizeChange = (newSize: string) => {
    setFontSize(newSize);
    onFontSizeChange?.(Number(newSize));
    // Pasted HTML often carries inline font-size on child elements that override
    // the parent's font-size. Clear those so the new size takes effect everywhere.
    if (editorRef.current) {
      editorRef.current.querySelectorAll<HTMLElement>("*").forEach((el) => {
        el.style.fontSize = "";
      });
      // Persist both the editor content and the selected root font size.
      syncEditorValue({ fontSize: newSize });
    }
  };

  const handleLineSpacingChange = (newSpacing: string) => {
    setLineSpacing(newSpacing);
    // Same issue for line-height — clear child overrides so parent value cascades.
    if (editorRef.current) {
      editorRef.current.querySelectorAll<HTMLElement>("*").forEach((el) => {
        el.style.lineHeight = "";
      });
      // Keep parent state in sync (same reason as handleFontSizeChange above).
      syncEditorValue({ lineSpacing: newSpacing });
    }
  };

  const formatButton = (
    icon: React.ReactNode,
    command: string,
    title: string,
    isActive: boolean,
    value?: string
  ) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-pressed={isActive}
      className={cn(
        "h-8 w-8 p-0",
        isActive && "bg-primary text-primary-foreground hover:bg-primary/90 border-primary"
      )}
      onMouseDown={(e) => {
        rememberSelection();
        e.preventDefault();
      }}
      onClick={() => {
        execCommand(command, value);
        // Update active formats after command executes
        setTimeout(() => updateActiveFormats(), 0);
      }}
      disabled={disabled}
      title={title}
    >
      {icon}
    </Button>
  );

  return (
    <div className={cn("space-y-2", fillHeight && "flex min-h-0 flex-1 flex-col space-y-0")}>
      {label && <Label className="text-sm font-medium">{label}</Label>}

      {/* Toolbar */}
      <div className={cn(
        "high-court-rich-editor-toolbar relative z-20 flex shrink-0 flex-wrap gap-1 overflow-visible border rounded-t-md bg-slate-50 p-2 dark:bg-slate-900",
        fillHeight && "sticky top-0 rounded-none border-x-0 border-t-0"
      )}>
        {/* Text Format */}
        <div className="flex gap-1 border-r pr-2">
          {formatButton(<Bold className="h-4 w-4" />, "bold", "Bold (Ctrl+B)", activeFormats.bold)}
          {formatButton(
            <Italic className="h-4 w-4" />,
            "italic",
            "Italic (Ctrl+I)",
            activeFormats.italic
          )}
          {formatButton(
            <Underline className="h-4 w-4" />,
            "underline",
            "Underline / remove underline (Ctrl+U)",
            activeFormats.underline
          )}
        </div>

        {/* Font Size */}
        <div className="flex items-center gap-2 border-r pr-2">
          <Type className="h-4 w-4 text-muted-foreground" />
          <Select value={fontSize} onValueChange={handleFontSizeChange} disabled={disabled}>
            <SelectTrigger className="h-8 w-20 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="min-w-0">
              <SelectItem value="12">12px</SelectItem>
              <SelectItem value="14">14px</SelectItem>
              <SelectItem value="16">16px</SelectItem>
              <SelectItem value="18">18px</SelectItem>
              <SelectItem value="20">20px</SelectItem>
              <SelectItem value="24">24px</SelectItem>
              <SelectItem value="28">28px</SelectItem>
              <SelectItem value="32">32px</SelectItem>
              <SelectItem value="40">40px</SelectItem>
              <SelectItem value="48">48px</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Line Spacing */}
        <div className="flex items-center gap-2 border-r pr-2">
          <Maximize2 className="h-4 w-4 text-muted-foreground" />
          <Select value={lineSpacing} onValueChange={handleLineSpacingChange} disabled={disabled}>
            <SelectTrigger className="h-8 w-24 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="min-w-0">
              <SelectItem value="1">1</SelectItem>
              <SelectItem value="1.25">1.25</SelectItem>
              <SelectItem value="1.5">1.5</SelectItem>
              <SelectItem value="1.75">1.75</SelectItem>
              <SelectItem value="2">2</SelectItem>
              <SelectItem value="2.5">2.5</SelectItem>
              <SelectItem value="3">3</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Alignment */}
        <div className="flex gap-1 border-r pr-2">
          {formatButton(
            <AlignLeft className="h-4 w-4" />,
            "justifyLeft",
            "Align Left",
            activeFormats.alignLeft
          )}
          {formatButton(
            <AlignCenter className="h-4 w-4" />,
            "justifyCenter",
            "Align Center",
            activeFormats.alignCenter
          )}
          {formatButton(
            <AlignRight className="h-4 w-4" />,
            "justifyRight",
            "Align Right",
            activeFormats.alignRight
          )}
          {formatButton(
            <AlignJustify className="h-4 w-4" />,
            "justifyFull",
            "Justify",
            activeFormats.alignJustify
          )}
        </div>
      </div>

      {/* Editor Area */}
      <div
        id={editorId}
        ref={editorRef}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onBlur={() => {
          if (editorRef.current) {
            syncEditorValue();
          }
        }}
        onMouseUp={() => {
          rememberSelection();
          updateActiveFormats();
        }}
        onKeyUp={() => {
          rememberSelection();
          updateActiveFormats();
        }}
        contentEditable={!disabled}
        spellCheck={spellCheck}
        aria-disabled={disabled}
        suppressContentEditableWarning
        className={cn(
          "rich-editor-content",
          insertTabOnTab && "shorthand-rich-content rich-content-preview",
          fillHeight
            ? "flex-1 min-h-0 p-4 bg-white dark:bg-zinc-900 focus:outline-none overflow-y-auto overflow-x-hidden"
            : "min-h-[200px] p-4 border-2 rounded-b-md bg-white dark:bg-zinc-900 focus:outline-none focus:border-primary/50 overflow-y-auto overflow-x-hidden",
          fontClass,
          className
        )}
        style={{ fontSize: `${fontSize}px`, lineHeight: lineSpacing }}
      />

      {/* Word Count */}
      {showWordCount && (() => {
        const clean = stripShorthandHtmlForMetrics(value);
        const words = clean ? clean.split(" ").filter(Boolean).length : 0;
        const chars = clean.replace(/\s/g, "").length;
        return (
          <p className={cn("text-xs text-muted-foreground", fillHeight && "px-4 py-2 border-t shrink-0 bg-muted/30")}>
            {words} words | {chars} characters
          </p>
        );
      })()}
    </div>
  );
}

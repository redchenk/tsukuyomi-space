// Named imports let Vite discard the unused Lucide catalogue. Keep the existing
// product keys so API-driven menus and translated routes share the same icons.
import {
  Captions, Library, ListMusic, Repeat, Repeat1, Shuffle, VolumeX,
  Activity, ChartSpline, PanelsTopLeft, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, AudioLines, Bell, Bold, BookOpen,
  Bookmark, Bot, Brush, Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleQuestionMark,
  Clock, Cloud, Code, Compass, Contact, Copy,
  CreditCard, Crown, Download, Ellipsis, Eraser, ExternalLink, Eye, EyeOff, Feather, FileText, FolderOpen, ListFilter, Reply,
  Gamepad2, GripVertical, Hand, Heading2, Heading3, Heart, Highlighter, History, House,
  Image, Info, Italic, KeyRound, Languages, Laptop, Layers, LayoutGrid, Link, List, ListOrdered,
  LoaderCircle, Lock, LogOut, Mail, MailOpen, Mails, Maximize, Menu, MessageCircle, MessagesSquare, PenTool, Sprout, Mic, Minimize, Minus, Monitor,
  Moon, MoonStar, Move, Music, PaintBucket, Palette, PanelRight, Paperclip, Pause, PenLine, Pipette,
  Play, Plus, Quote, Redo2, RefreshCw, Rss, Scan, Search, Send, Settings, Shield, SkipBack,
  SkipForward, SlidersHorizontal, Smartphone, Sparkles, SquarePen, Star, StickyNote, Strikethrough,
  Sun, Trash2, Type, Umbrella, Undo2, Upload, User, UserCheck, UserPlus, Users, Volume2, X, ZoomIn,
  ZoomOut, createLucideIcon
} from '@lucide/vue';

// Lucide no longer ships trademarks. This is the existing GitHub sign-in mark.
const GitHub = createLucideIcon('Github', [['path', { d: 'M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77a5.07 5.07 0 0 0-.09-3.77s-1.18-.35-3.91 1.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22' }]]);
export const icons = Object.freeze({
  captions: Captions, library: Library, listMusic: ListMusic, repeat: Repeat, repeatOne: Repeat1, shuffle: Shuffle, volumeOff: VolumeX,
  activity: Activity, chart: ChartSpline, dashboard: PanelsTopLeft,
  arrowDown: ArrowDown, arrowLeft: ArrowLeft, arrowRight: ArrowRight, arrowUp: ArrowUp,
  arrowUpRight: ArrowUpRight, audioLines: AudioLines, badge: Contact, bell: Bell,
  bold: Bold, book: BookOpen, bookmark: Bookmark, bot: Bot,
  brush: Brush, calendar: Calendar, check: Check, chevronDown: ChevronDown, chevronLeft: ChevronLeft,
  chevronRight: ChevronRight, chevronUp: ChevronUp, clock: Clock, cloud: Cloud,
  code: Code, sprout: Sprout, compass: Compass, copy: Copy, creditCard: CreditCard,
  crown: Crown, download: Download, ellipsis: Ellipsis,
  eraser: Eraser, external: ExternalLink, eye: Eye, eyeOff: EyeOff,
  fileText: FileText, gamepad: Gamepad2, github: GitHub,
  grid: LayoutGrid, gripVertical: GripVertical, hand: Hand, heading2: Heading2,
  heading3: Heading3, heart: Heart, helpCircle: CircleQuestionMark, highlighter: Highlighter,
  history: History, home: House, image: Image, info: Info,
  italic: Italic, keyRound: KeyRound, languages: Languages, laptop: Laptop,
  layers: Layers, link: Link, list: List, listOrdered: ListOrdered,
  loader: LoaderCircle, lock: Lock, logOut: LogOut, mail: Mail, mailOpen: MailOpen, mails: Mails, feather: Feather,
  maximize: Maximize, menu: Menu, message: MessageCircle, messages: MessagesSquare, penTool: PenTool, mic: Mic,
  minimize: Minimize, minus: Minus, monitor: Monitor, moon: Moon,
  moonStar: MoonStar, move: Move, music: Music, note: StickyNote,
  paintBucket: PaintBucket, palette: Palette, panelRight: PanelRight, paperclip: Paperclip,
  pause: Pause, penLine: PenLine, pipette: Pipette, play: Play,
  plaza: Umbrella, plus: Plus, quote: Quote, redo: Redo2,
  folderOpen: FolderOpen, listFilter: ListFilter, reply: Reply,
  refresh: RefreshCw, rss: Rss, scan: Scan, search: Search,
  send: Send, settings: Settings, shield: Shield, skipBack: SkipBack,
  skipForward: SkipForward, sliders: SlidersHorizontal, smartphone: Smartphone, sparkles: Sparkles,
  squarePen: SquarePen, star: Star, strikethrough: Strikethrough, sun: Sun,
  trash: Trash2, undo: Undo2, upload: Upload, user: User,
  userCheck: UserCheck, userPlus: UserPlus, users: Users, volume: Volume2,
  type: Type, x: X, zoomIn: ZoomIn, zoomOut: ZoomOut
});

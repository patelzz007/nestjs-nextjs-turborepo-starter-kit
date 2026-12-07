import {
	AlignLeft,
	Archive,
	ArrowRight,
	ArrowUpRight,
	Bell,
	Bookmark,
	BookOpen,
	Boxes,
	ChevronDown,
	ChevronRight,
	CircleAlert,
	CircleCheck,
	CircleHelp,
	Compass,
	Cookie,
	Copy,
	CreditCard,
	Database,
	ExternalLink,
	FileCode2,
	FileText,
	Fingerprint,
	Flag,
	Gauge,
	Gift,
	GitPullRequest,
	Globe,
	HardDrive,
	HeartPulse,
	Info,
	KeyRound,
	Layers,
	LayoutDashboard,
	Lightbulb,
	ListChecks,
	ListTodo,
	LogIn,
	Mail,
	Map,
	Medal,
	Menu,
	MessageSquare,
	Moon,
	Newspaper,
	Package,
	Palette,
	PanelLeft,
	Pencil,
	Radar,
	RefreshCw,
	Rocket,
	Rss,
	ScanLine,
	ScrollText,
	Search,
	Send,
	Server,
	ShieldCheck,
	Snowflake,
	SquareKanban,
	Store,
	Sun,
	SunMoon,
	ThumbsDown,
	ThumbsUp,
	Timer,
	TriangleAlert,
	Users,
	Webhook,
	Wrench,
	X,
	Zap,
	type LucideIcon,
	type LucideProps,
} from "lucide-react";
import { createElement, forwardRef, type ReactElement } from "react";

/** The GitHub mark's path in lucide's 24×24 grid (lucide no longer ships brand icons). */
export const GITHUB_MARK_PATH =
	"M12 2C6.48 2 2 6.58 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.49v-1.7c-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.86.09-.67.35-1.12.64-1.38-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.3.1-2.72 0 0 .84-.28 2.75 1.05A9.3 9.3 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.42.2 2.46.1 2.72.64.72 1.03 1.64 1.03 2.76 0 3.94-2.34 4.81-4.57 5.06.36.32.68.94.68 1.9v2.82c0 .27.18.6.69.49A10.25 10.25 0 0 0 22 12.25C22 6.58 17.52 2 12 2z";

/** Default glyph size (px) when a caller passes none: the site's 14px chrome text sits beside it. */
const DEFAULT_ICON_SIZE = 16;

/** The GitHub mark as a lucide-compatible icon: a filled path, same props and ref as every other icon. */
export const GithubMark: LucideIcon = forwardRef<SVGSVGElement, LucideProps>(function GithubMark({ size = DEFAULT_ICON_SIZE, ...props }, ref): ReactElement {
	return createElement(
		"svg",
		{ ref, xmlns: "http://www.w3.org/2000/svg", width: size, height: size, viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true", ...props },
		createElement("path", { d: GITHUB_MARK_PATH }),
	);
});

/**
 * Every icon the site renders, by name (`lucide-react`, the same set `@workspace/ui` uses). Keeping an
 * explicit registry means only these icons are bundled and a typo in a name fails at compile time.
 */
export const ICONS = {
	alignLeft: AlignLeft,
	archive: Archive,
	arrowRight: ArrowRight,
	arrowUpRight: ArrowUpRight,
	bell: Bell,
	bookmark: Bookmark,
	bookOpen: BookOpen,
	boxes: Boxes,
	chevronDown: ChevronDown,
	chevronRight: ChevronRight,
	circleAlert: CircleAlert,
	circleCheck: CircleCheck,
	circleHelp: CircleHelp,
	compass: Compass,
	cookie: Cookie,
	copy: Copy,
	creditCard: CreditCard,
	database: Database,
	externalLink: ExternalLink,
	fileCode: FileCode2,
	fileText: FileText,
	fingerprint: Fingerprint,
	flag: Flag,
	gauge: Gauge,
	gift: Gift,
	github: GithubMark,
	gitPullRequest: GitPullRequest,
	globe: Globe,
	hardDrive: HardDrive,
	heartPulse: HeartPulse,
	info: Info,
	keyRound: KeyRound,
	layers: Layers,
	layoutDashboard: LayoutDashboard,
	lightbulb: Lightbulb,
	listChecks: ListChecks,
	listTodo: ListTodo,
	logIn: LogIn,
	mail: Mail,
	map: Map,
	medal: Medal,
	menu: Menu,
	messageSquare: MessageSquare,
	moon: Moon,
	newspaper: Newspaper,
	package: Package,
	palette: Palette,
	panelLeft: PanelLeft,
	pencil: Pencil,
	radar: Radar,
	refreshCw: RefreshCw,
	rocket: Rocket,
	rss: Rss,
	scanLine: ScanLine,
	scrollText: ScrollText,
	search: Search,
	send: Send,
	server: Server,
	shieldCheck: ShieldCheck,
	snowflake: Snowflake,
	squareKanban: SquareKanban,
	store: Store,
	sun: Sun,
	sunMoon: SunMoon,
	thumbsDown: ThumbsDown,
	thumbsUp: ThumbsUp,
	timer: Timer,
	triangleAlert: TriangleAlert,
	users: Users,
	webhook: Webhook,
	wrench: Wrench,
	x: X,
	zap: Zap,
} satisfies Readonly<Record<string, LucideIcon>>;

export type IconName = keyof typeof ICONS;

/**
 * The component for a registered icon name.
 *
 * **How to use:** `const Icon = iconComponent(item.icon)`.
 * **Where to use:** components that draw a guide's or section's icon.
 * **Design:** a registry keyed by name, so loader data carries a string, not a component.
 */
export function iconComponent(name: IconName): LucideIcon {
	return ICONS[name];
}

/** Sidebar / card icon per guide id (`docs/<id>.md`); unmapped guides use `fileText`. */
export const DOC_ICONS: Readonly<Record<string, IconName>> = {
	README: "bookOpen",
	"user-guide/README": "compass",
	"technical/README": "layers",
	"user-guide/01-platform-setup": "rocket",
	"user-guide/02-merchant-onboarding": "listChecks",
	"user-guide/03-stores-and-team": "users",
	"user-guide/04-rewards": "gift",
	"user-guide/05-customer-claims": "zap",
	"user-guide/06-pos-checkout": "server",
	"user-guide/07-referrals": "send",
	"user-guide/08-analytics": "gauge",
	"user-guide/09-platform-administration": "layoutDashboard",
	"user-guide/10-account-and-security": "shieldCheck",
	"technical/getting-started": "rocket",
	"technical/architecture": "layers",
	"technical/dos-and-donts": "circleCheck",
	"technical/adding-a-feature": "wrench",
	"technical/api/README": "fileCode",
	"technical/api-reference/README": "fileCode",
	"technical/pos-integration": "server",
	"technical/database": "database",
	"technical/messaging": "messageSquare",
	"technical/authorization/overview": "shieldCheck",
	"technical/authorization/backend": "server",
	"technical/authorization/tenancy-and-rls": "database",
	"technical/authorization/frontend": "layoutDashboard",
	"technical/authorization/recipes": "listChecks",
	"technical/security/authentication": "keyRound",
	"technical/security/token-refresh": "refreshCw",
	"technical/storage/overview": "hardDrive",
	"technical/email/resend-setup": "send",
	"technical/email/templates": "mail",
	"technical/frontend/toast": "bell",
	"technical/tooling/typescript": "fileCode",
	"technical/tooling/oxlint": "shieldCheck",
	"technical/tooling/dependencies": "package",
	"technical/operations/ci": "timer",
	"technical/operations/observability": "radar",
	"technical/operations/transaction-log": "scrollText",
	"technical/frontend/network-quality": "gauge",
	"adr/README": "archive",
	// The generated API reference: one page per group of endpoints (packages/docs-renderer/src/api-reference/pages.ts).
	"technical/api-reference/auth-and-sessions": "keyRound",
	"technical/api-reference/access-control": "shieldCheck",
	"technical/api-reference/platform-admin": "layoutDashboard",
	"technical/api-reference/merchant-tenants": "store",
	"technical/api-reference/customer-rewards": "gift",
	"technical/api-reference/customer-tiers": "medal",
	"technical/api-reference/pos": "scanLine",
	"technical/api-reference/payments": "creditCard",
	"technical/api-reference/webhooks": "webhook",
	"technical/api-reference/docs-publishing": "fileCode",
	"technical/api-reference/privacy": "fingerprint",
	"technical/api-reference/files": "hardDrive",
	"technical/api-reference/email": "mail",
	"technical/api-reference/notifications": "bell",
	"technical/api-reference/geography": "globe",
	"technical/api-reference/github": "github",
	"technical/api-reference/github-pull-requests": "gitPullRequest",
	"technical/api-reference/catalog-samples": "package",
	"technical/api-reference/feature-flags": "flag",
	"technical/api-reference/saved-views": "bookmark",
	"technical/api-reference/kanban": "squareKanban",
	"technical/api-reference/platform-operations": "server",
	"technical/api-reference/system": "heartPulse",
};

/** Section icon per `meta.json` separator label; unmapped sections use `layoutDashboard`. */
export const SECTION_ICONS: Readonly<Record<string, IconName>> = {
	"Start Here": "bookOpen",
	"User Guide": "compass",
	"Engineering Basics": "rocket",
	API: "fileCode",
	"Configuration & Data": "database",
	Authorization: "shieldCheck",
	Security: "keyRound",
	"Storage & Email": "hardDrive",
	"Frontend & Tooling": "wrench",
	Operations: "server",
	Decisions: "archive",
	"More Guides": "fileText",
};

/**
 * A guide's icon name (`fileText` when unmapped).
 *
 * **How to use:** `docIcon("technical/database")`.
 * **Where to use:** navigation items and page meta.
 * **Design:** a lookup table with a default (OCP).
 */
export function docIcon(id: string): IconName {
	return DOC_ICONS[id] ?? "fileText";
}

/**
 * A sidebar section's icon name (`layoutDashboard` when unmapped).
 *
 * **How to use:** `sectionIcon("Operations")`.
 * **Where to use:** navigation sections.
 * **Design:** a lookup table with a default (OCP).
 */
export function sectionIcon(title: string): IconName {
	return SECTION_ICONS[title] ?? "layoutDashboard";
}

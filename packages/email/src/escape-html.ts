/**
 * HTML-escapes a value: `&`, `<`, `>`, `"` and `'`. Any user-controlled text that reaches an email's HTML must go
 * through it — a raw `<script>` would otherwise run in the mail client.
 *
 * **How to use:** `` `<pre>${escapeHtml(sms.text)}</pre>` ``.
 * **Where to use:** every interpolation into email HTML outside a template (templates use their `escape` helper,
 * which is this function).
 * **Design:** SRP — the one escaping rule of the kit (DRY); pure.
 */
export function escapeHtml(value: string | number): string {
	return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

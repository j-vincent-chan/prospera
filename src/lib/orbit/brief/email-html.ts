/**
 * The brief as HTML, in the outreach email's design: the same header,
 * palette, type and table layout, from the same module. Pure.
 *
 * Each opportunity has three answers. Each is a plain link to the person's
 * own page, where the answer is sent by a press. The email itself records
 * nothing.
 */
import { EMAIL_KIT, escapeHtml, ORG_ADDRESS, type OutreachEmailAssets } from "@/lib/email/outreach-email-html";
import type { BriefEmail, BriefItem } from "@/lib/orbit/brief/model";
import { ANSWER_WORD } from "@/lib/orbit/investigator/model";

const { C, SANS, SERIF, T, lh, text, eyebrow, header } = EMAIL_KIT;

function answerButton(href: string, label: string, filled: boolean): string {
  const cell = filled ? `bgcolor="${C.navy}" style="background-color:${C.navy};border:1px solid ${C.navy};border-radius:6px;padding:11px 18px;"` : `style="border:1px solid ${C.tintLine};border-radius:6px;padding:11px 18px;"`;
  return `
                      <td class="ans" style="padding:0 8px 8px 0;">
                        <table ${T}><tr><td align="center" ${cell}>
                          <a href="${escapeHtml(href)}" style="display:inline-block;font-family:${SANS};font-size:15px;${lh(16)}font-weight:bold;color:${filled ? "#ffffff" : C.navy};text-decoration:none;white-space:nowrap;">${escapeHtml(label)}</a>
                        </td></tr></table>
                      </td>`;
}

function item(i: BriefItem): string {
  const over = [i.from, i.overline].filter(Boolean).join(" · ");
  return `
        <tr>
          <td class="px" style="padding:22px 40px 0 40px;">
            <table ${T} width="100%" style="border-top:1px solid ${C.hairline};">
              <tr><td style="padding-top:20px;${text(13, 19, C.muted)}">${escapeHtml(over)}</td></tr>
              <tr><td class="h1" style="padding-top:7px;font-family:${SERIF};font-size:21px;${lh(28)}font-weight:bold;color:${C.navy};">${escapeHtml(i.title)}</td></tr>${
                i.why
                  ? `
              <tr><td style="padding-top:9px;${text(16, 26, C.ink)}">${escapeHtml(i.why)}</td></tr>`
                  : ""
              }${
                i.takes
                  ? `
              <tr><td style="padding-top:8px;${text(14, 22, C.body)}">${escapeHtml(i.takes)}</td></tr>`
                  : ""
              }
              <tr>
                <td style="padding-top:15px;">
                  <table ${T}>
                    <tr>${answerButton(i.urls.interested, ANSWER_WORD.interested, true)}${answerButton(i.urls.not_now, ANSWER_WORD.not_now, false)}${answerButton(i.urls.not_for_me, ANSWER_WORD.not_for_me, false)}
                    </tr>
                  </table>
                </td>
              </tr>
              <tr><td style="padding-top:4px;${text(12, 18, C.muted)}">${escapeHtml(i.note)}</td></tr>
            </table>
          </td>
        </tr>`;
}

/** The full document, for the mail function or an <iframe srcDoc>. */
export function renderBriefEmail(email: BriefEmail, assets: OutreachEmailAssets): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="light" />
<meta name="supported-color-schemes" content="light" />
<title>${escapeHtml(email.subject)}</title>
<style>
  @media only screen and (max-width:620px){
    .px{padding-left:22px!important;padding-right:22px!important}
    .h1{font-size:18px!important;line-height:1.3!important}
    .ans{display:block!important;width:100%!important;padding-right:0!important}
    .ans table{width:100%!important}
    .ans a{display:block!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.canvas};">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;mso-hide:all;">${escapeHtml(email.preheader.slice(0, 140))}</span>

<table ${T} width="100%" style="background-color:${C.canvas};">
  <tr>
    <td align="center" style="padding:28px 12px;">

      <table ${T} width="600" style="width:100%;max-width:600px;background-color:${C.card};border-radius:4px;">
${header(assets)}

        <tr>
          <td class="px" style="padding:24px 40px 0 40px;${eyebrow(C.muted, "1px", false)}">${escapeHtml(email.from)}</td>
        </tr>
        <tr>
          <td class="px h1" style="padding:8px 40px 0 40px;font-family:${SERIF};font-size:25px;${lh(32)}font-weight:bold;color:${C.navy};">${escapeHtml(email.heading)}</td>
        </tr>
        <tr>
          <td class="px" style="padding:8px 40px 0 40px;${text(15, 23, C.body)}">${escapeHtml(email.sub)}</td>
        </tr>
${email.items.map(item).join("")}

        <tr>
          <td class="px" style="padding:24px 40px 0 40px;">
            <table ${T} width="100%" style="border-top:1px solid ${C.hairline};"><tr><td style="padding-top:18px;${text(13, 20, C.muted)}">${escapeHtml([email.more, email.footer].filter(Boolean).join(" "))}</td></tr></table>
          </td>
        </tr>
        <tr>
          <td class="px" style="padding:10px 40px 28px 40px;${text(14, 20, C.teal)}"><a href="${escapeHtml(email.pageUrl)}" style="color:${C.teal};text-decoration:underline;">Open your page</a></td>
        </tr>

      </table>

      <table ${T} width="600" style="width:100%;max-width:600px;">
        <tr>
          <td align="center" style="padding:16px 24px 0 24px;${text(11, 18, C.muted)}">${escapeHtml(ORG_ADDRESS)}</td>
        </tr>
      </table>

    </td>
  </tr>
</table>
</body>
</html>`;
}

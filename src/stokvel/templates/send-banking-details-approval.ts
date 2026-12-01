import { baseEmailLayout } from "../../../libs/common/src/email/email.layouts";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    };
    return entities[character];
  });
}

export function sendBankingDetailsApprovalTemplate(opts: {
  recipientName: string;
  stokvelName: string;
  proposedBy: string;
  reviewLink: string;
}): string {
  const stokvelName = escapeHtml(opts.stokvelName);
  const proposedBy = escapeHtml(opts.proposedBy);
  const reviewLink = escapeHtml(opts.reviewLink);
  const body = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
      <h2 style="color: #0f172a; margin-top: 0;">Banking details need your approval</h2>
      <p style="color: #475569; font-size: 14px; line-height: 1.6;">
        Hi ${escapeHtml(opts.recipientName)}, ${proposedBy} has submitted banking details for
        <strong>${stokvelName}</strong>. Please sign in to review the proposal in the stokvel's Banking modal.
      </p>
      <p style="color: #475569; font-size: 14px; line-height: 1.6;">
        The details will remain hidden from members until two other active administrators approve them.
        For security, banking details are not included in this email.
      </p>
      <p style="text-align: center; margin: 24px 0;">
        <a href="${reviewLink}" style="display: inline-block; background: #10b981; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: bold;">
          Review banking proposal
        </a>
      </p>
    </div>`;

  return baseEmailLayout({
    body,
    title: `Banking details approval for ${stokvelName}`
  });
}

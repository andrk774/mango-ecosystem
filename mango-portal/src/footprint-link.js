import {escape as esc} from './security.js';

// Rendered only on the signed-in portal. No inline scripts or third-party requests.
export function footprintLink(session,csrf,english=false) {
  if (!session) return '';
  const unread=session.footprint?.unread||0;
  const label=english?'Digital footprint':'Цифровой след';
  const warn=english?'Unread alerts':'Новые предупреждения';
  const script=session.footprint?.enabled?
    `<script defer src="/footprint-links.js" data-csrf="${esc(csrf)}"></script>`:'';
  return `<a class="text-link footprint-link" href="/footprint">${label}<span aria-live="polite" data-alert-label="${warn}">${unread?` · ${warn} (${unread})`:''}</span></a>${script}`;
}

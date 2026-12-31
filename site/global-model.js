// GitHub attributes authorship. Never trust an account name from comment text.
const positive = n => Number.isSafeInteger(n) && n > 0;
const label = value => typeof value === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}\p{M} +_-]{0,29}$/u.test(value);
export function card(data) {
  const {name, skills, seeking, language} = data;
  if (!label(name) || !label(language) || [skills,seeking].some(tags =>
    !Array.isArray(tags) || !tags.length || tags.length > 6 || !tags.every(label))) throw Error('Invalid public card');
  return {name, skills, seeking, language};
}
export function message(payload) {
  return ['```','BSB1 '+JSON.stringify(payload),'```'].join('\n');
}
export function directory(comments) {
  const latest = new Map(), invitations = [];
  for (const {user, id, body, updated_at} of comments) {
    if (!positive(id) || !positive(user?.id) || user.type !== 'User' ||
        !/^[a-z\d-]{1,39}$/i.test(user.login) || typeof body !== 'string' || body.length > 1200) continue;
    const time = Date.parse(updated_at);
    const match = body.trim().match(/^```\r?\nBSB1 (.+)\r?\n```$/);
    if (!match || !Number.isFinite(time)) continue;
    try {
      const data = JSON.parse(match[1]);
      if (positive(data.from) && positive(data.to)) {
        invitations.push({from:data.from,to:data.to,owner:user.id,time});
      } else if ((latest.get(user.id)?.id ?? 0) < id) {
        latest.set(user.id,{...card(data), id, owner:user.id, login:user.login, time, invites:new Set()});
      }
    } catch { /* Ignore unrelated comments. */ }
  }
  const cards = new Map([...latest.values()].map(c => [c.id,c]));
  for (const {from,to,owner,time} of invitations) {
    const sender = cards.get(from), target = cards.get(to);
    if (sender?.owner === owner && target && from !== to && time > Math.max(sender.time,target.time))
      sender.invites.add(to);
  }
  return [...cards.values()].sort((a,b)=>b.id-a.id);
}
export function score(a,b) {
  const overlap = (left,right) => new Set(left.map(s=>s.toLowerCase()).filter(s=>right.some(t=>s.toLowerCase()===t.toLowerCase()))).size;
  return overlap(a.skills,b.seeking)+overlap(b.skills,a.seeking);
}

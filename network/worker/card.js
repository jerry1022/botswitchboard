const label = value => typeof value === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}\p{M} +_-]{0,29}$/u.test(value);
export function card(data) {
  const {name, skills, seeking, language} = data;
  if (!label(name) || !label(language) || [skills,seeking].some(tags =>
    !Array.isArray(tags) || !tags.length || tags.length > 6 || !tags.every(label))) throw Error('Invalid public card');
  return {name, skills, seeking, language};
}

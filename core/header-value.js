export const hasNonAscii = value => /[^\x00-\x7f]/.test(value);

// Only split a single ASCII token followed by an explicit Chinese annotation.
export function splitValueComment(value, comment = "") {
  if (comment.trim()) return null;
  const match = /^([\x21-\x7e]+)[ \t]+(.+)$/u.exec(value);
  if (!match || !/\p{Script=Han}/u.test(match[2])) return null;
  return {value:match[1],comment:match[2].trim()};
}

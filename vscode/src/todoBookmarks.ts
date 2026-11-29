export function findTodoBookmarks(text: string): Array<{ line: number; character: number; title: string }> {
  return text.split(/\r\n|\n|\r/).flatMap((line, index) => {
    const match = /\bTODO\b\s*:?[\t ]*(.*)/i.exec(line);
    if (!match) return [];
    const title = match[1].replace(/\s*\*\/\s*$/, '').trim();
    return title ? [{ line: index, character: match.index, title }] : [];
  });
}

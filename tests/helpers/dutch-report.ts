/** Read the unknown words back from a Dutch spelling report: both the likely lines and the groups. */
export interface Reported {
  word: string;
  count: number;
  position: number;
  group: string;
}

export function reportedWords(out: string): Reported[] {
  const found: Reported[] = [];
  for (const line of out.split('\n')) {
    const likely = /^- (?!\[)(\S+)(?: \[(\d+)x\])? → .*\(position (\d+)\)$/.exec(line);
    if (likely) found.push({ word: likely[1], count: Number(likely[2] ?? 1), position: Number(likely[3]), group: 'likely' });
    const group = /^- (names|compounds|english|other): (.+)$/.exec(line);
    for (const item of group?.[2].split(', ') ?? []) {
      const m = /^(\S+)(?: \[(\d+)x\])? @(\d+)(?: \(\S+\))?$/.exec(item);
      if (!m) throw new Error(`unreadable group item: ${item}`);
      found.push({ word: m[1], count: Number(m[2] ?? 1), position: Number(m[3]), group: group![1] });
    }
  }
  return found;
}

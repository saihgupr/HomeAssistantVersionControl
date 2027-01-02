// Diff.diffLines() slows down sharply with the number of changed lines, so a
// large dashboard could block the page for minutes. This splits both texts at
// the lines that occur exactly once in each of them (a patience diff) and only
// runs diffLines() on the short stretches in between. The result has the same
// shape as the result of Diff.diffLines().
function patienceDiffLines(oldText, newText) {
  const splitLines = text => text.match(/[^\n]*\n|[^\n]+$/g) || [];
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const parts = [];
  let removed = '';
  let added = '';

  const flushChanges = () => {
    if (removed) parts.push({ value: removed, removed: true, added: undefined });
    if (added) parts.push({ value: added, removed: undefined, added: true });
    removed = '';
    added = '';
  };

  const addCommon = value => {
    if (!value) return;
    flushChanges();
    const last = parts[parts.length - 1];
    if (last && !last.added && !last.removed) last.value += value;
    else parts.push({ value });
  };

  const compare = (oldStart, oldEnd, newStart, newEnd) => {
    let start = oldStart;
    while (start < oldEnd && newStart < newEnd && oldLines[start] === newLines[newStart]) {
      start++;
      newStart++;
    }
    addCommon(oldLines.slice(oldStart, start).join(''));
    oldStart = start;

    const commonEnd = oldEnd;
    while (oldEnd > oldStart && newEnd > newStart && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }

    const anchors = oldStart < oldEnd && newStart < newEnd
      ? findUniqueCommonLines(oldLines, oldStart, oldEnd, newLines, newStart, newEnd)
      : [];

    if (anchors.length) {
      for (const anchor of anchors) {
        compare(oldStart, anchor.oldIndex, newStart, anchor.newIndex);
        addCommon(oldLines[anchor.oldIndex]);
        oldStart = anchor.oldIndex + 1;
        newStart = anchor.newIndex + 1;
      }
      compare(oldStart, oldEnd, newStart, newEnd);
    } else {
      const oldPart = oldLines.slice(oldStart, oldEnd).join('');
      const newPart = newLines.slice(newStart, newEnd).join('');
      if (oldPart && newPart) {
        Diff.diffLines(oldPart, newPart).forEach(part => {
          if (part.removed) removed += part.value;
          else if (part.added) added += part.value;
          else addCommon(part.value);
        });
      } else {
        removed += oldPart;
        added += newPart;
      }
    }

    addCommon(oldLines.slice(oldEnd, commonEnd).join(''));
  };

  compare(0, oldLines.length, 0, newLines.length);
  flushChanges();
  return parts;
}

// Lines that occur once in both ranges, reduced to the longest run that is in
// the same order on both sides.
function findUniqueCommonLines(oldLines, oldStart, oldEnd, newLines, newStart, newEnd) {
  const indexUnique = (lines, start, end) => {
    const indexes = new Map();
    for (let i = start; i < end; i++) indexes.set(lines[i], indexes.has(lines[i]) ? -1 : i);
    return indexes;
  };
  const oldIndexes = indexUnique(oldLines, oldStart, oldEnd);
  const newIndexes = indexUnique(newLines, newStart, newEnd);

  const piles = [];
  for (const [line, oldIndex] of oldIndexes) {
    const newIndex = newIndexes.get(line);
    if (oldIndex === -1 || newIndex === undefined || newIndex === -1) continue;

    let low = 0;
    let high = piles.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (piles[middle].newIndex < newIndex) low = middle + 1;
      else high = middle;
    }
    piles[low] = { oldIndex, newIndex, previous: piles[low - 1] };
  }

  const anchors = [];
  for (let anchor = piles[piles.length - 1]; anchor; anchor = anchor.previous) anchors.push(anchor);
  return anchors.reverse();
}

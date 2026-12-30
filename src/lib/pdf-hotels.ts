// PDF text order is paint order. A Sheets export can paint the linked names
// last, after the entire dates column. Use baselines, then horizontal gaps.
type Run = { x: number; y: number; end: number; size: number; text: string };
type Line = { y: number; cells: Run[] };

function linesOf(runs: Run[]) {
  const lines: Line[] = [];
  for (const run of runs.sort((a, b) => b.y - a.y)) {
    let line = lines.at(-1);
    if (!line || line.y - run.y > run.size * 0.38) {
      line = { y: run.y, cells: [] };
      lines.push(line);
    }
    line.cells.push(run);
  }
  for (const line of lines) line.cells.sort((a, b) => a.x - b.x);
  return lines;
}

function join(cells: Run[]) {
  let text = "";
  for (const [i, cell] of cells.entries()) {
    if (i && cell.x - cells[i - 1].end > cell.size * 0.12) text += " ";
    text += cell.text;
  }
  return text.trim();
}

const range = /^(?:\d{4}[-/.])?\d{1,2}[-/.]\d{1,2}(?:[/.]\d{4})?(?:[-–—~〜→]|to|through)(?:(?:\d{4}[-/.])?\d{1,2}[-/.])?\d{1,2}(?:[/.]\d{4})?$/i;
const privateText = /https?:|www\.|@|\||\p{Sc}|\b(?:total|subtotal|payment|balance|confirmation|passport|reference|receipt|booking code)\b/iu;

export function pdfHotelRows(runs: Run[]): string[] {
  const lines = linesOf(runs);
  const header = lines.findIndex(({ cells }) =>
    /^dates?$/i.test(cells[0]?.text) && /^city$/i.test(cells[1]?.text) &&
    /^hotel(?: name)?$/i.test(cells[2]?.text));
  if (header < 0) return [];
  const [date, city, hotel, extra] = lines[header].cells;
  const size = date.size;
  if (city.x <= date.x || hotel.x <= city.x) return [];
  // Centered headings need midpoint boundaries. Left-aligned headings sit
  // over the first glyph of each cell, even for long wrapped names.
  const body = lines.slice(header + 1);
  const centered = body.some(({ cells }) => cells[0]?.x < date.x - size && /^\d+[/.]/.test(cells[0].text));
  const boundary = (a: Run, b: Run) => centered ? Math.min(a.end + size, (a.end + b.x) / 2) : b.x - size * 0.45;
  const cityX = boundary(date, city);
  const hotelX = boundary(city, hotel);
  const endX = extra ? boundary(hotel, extra) : Infinity;
  const rows: { date: string; city: string; name: string; y: number }[] = [];
  let prefix = "";
  let prefixY = Infinity;
  for (const { cells, y } of body) {
    const stamp = join(cells.filter(c => c.x < cityX)).replace(/\s+/g, "");
    const town = join(cells.filter(c => c.x >= cityX && c.x < hotelX));
    const name = join(cells.filter(c => c.x >= hotelX && c.x < endX));
    if (stamp && !/^[\d./~〜→–—-]+$/u.test(stamp) && !range.test(stamp)) break;
    if (privateText.test(stamp + " " + town + " " + name)) break;
    if (prefixY - y > size * 1.65) prefix = "";
    const prior = rows.at(-1);
    if (!stamp && !town && name) {
      if (prior && prior.y - y <= size * 1.6) {
        prior.name += " " + name;
        prior.y = y;
      } else {
        prefix = (prefix + " " + name).trim();
        prefixY = y;
      }
      continue;
    }
    if (!stamp && !town && !name) continue;
    // A wrapped date can break after the dash, or just before it.
    if (prior && (!town || !prior.city) && !range.test(prior.date) && prior.y - y <= size * 1.6 &&
        range.test(prior.date + stamp)) {
      prior.city ||= town;
      prior.date += stamp;
      prior.name = (prior.name + " " + name).trim();
      prior.y = y;
      continue;
    }
    rows.push({ date: stamp, city: town, name: (prefix + " " + name).trim(), y });
    prefix = "";
  }
  const result: string[] = [];
  for (const row of rows) {
    // Retain a clipped single date for manual review, without guessing checkout.
    if (!/\d[/.]\d/.test(row.date) && !range.test(row.date)) continue;
    if (!/\p{L}/u.test(row.name) || !/\p{L}/u.test(row.city)) continue;
    result.push("A: " + row.date + " | B: " + row.city + " | C: " + row.name + " |");
  }
  return result;
}

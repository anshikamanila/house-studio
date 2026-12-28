import { schedule, type ScheduleRow } from '@house/finishes';
import { wallNumber } from '@house/interaction';
import { areaText, lengthText, type Floor, type Project } from '@house/model';
import { downloadFile } from '../app/download.ts';
import { Swatch } from '../materials/Swatch.tsx';
import type { Editor } from '../plan2d/editor.ts';
import { Button, Dialog, DialogActions } from '../ui/controls.tsx';

function placeOf(floor: Floor | undefined, row: ScheduleRow): string {
  if (!floor) return '';
  const room = row.roomId ? floor.rooms[row.roomId]?.name ?? '' : 'Outside';
  if (row.on !== 'wall') return `${room}, ${row.on}`;
  const walls = [...new Set(row.refs.flatMap((ref) => ('wallId' in ref ? [wallNumber(floor, ref.wallId)] : [])))];
  const strip = row.refs[0]?.on === 'band' ? ', strip' : '';
  return `${room}, ${walls.length === 1 ? 'wall' : 'walls'} ${walls.join(' and ')}${strip}`;
}

/** What has been chosen, where it goes and how much of it there is. */
export function MaterialsDialog({ editor, project, onClose }: { editor: Editor; project: Project; onClose: () => void }) {
  const unit = project.settings.displayUnit;
  const rows = schedule(project);
  const several = project.floorOrder.length > 1;
  const cells = (row: ScheduleRow) => ({
    floor: project.floors[row.floorId]?.name ?? '', place: placeOf(project.floors[row.floorId], row), material: project.materials[row.materialId]?.name ?? '', area: areaText(row.area, unit),
    size: row.tile ? `${lengthText(row.tile.width, unit)} × ${lengthText(row.tile.height, unit)}` : '',
    tiles: row.count ? `${row.count.withSpare}` : row.tooMany ? 'Too many to count' : '', boxes: row.count?.boxes != null ? String(row.count.boxes) : '',
  });
  const totals = new Map<string, { row: ScheduleRow; area: number; tiles: number }>();
  for (const row of rows) {
    const key = `${row.materialId} ${row.tile?.width ?? ''} ${row.tile?.height ?? ''}`;
    const total = totals.get(key) ?? { row, area: 0, tiles: 0 };
    totals.set(key, { row, area: total.area + row.area, tiles: total.tiles + (row.count?.withSpare ?? 0) });
  }
  const download = () => {
    // Quoted, and never starting with a sign that a spreadsheet would run as a formula.
    const quote = (value: string) => `"${(/^[=+\-@]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
    const lines = [['Floor', 'Place', 'Material', 'Net area', 'Tile size', 'Tiles with spare', 'Boxes'], ...rows.map((row) => Object.values(cells(row)))];
    downloadFile(`${project.name} materials.csv`, `\uFEFF${lines.map((line) => line.map(quote).join(',')).join('\r\n')}`, 'text/csv');
  };
  const head = 'px-3 py-2 text-left font-medium text-ink-soft first:pl-0';
  const cell = 'px-3 py-2 align-top first:pl-0';
  return (
    <Dialog wide title="Materials and quantities" onClose={onClose}>
      {rows.length === 0 ? (
        <>
          <p>Nothing has a finish yet. Choose Tiles or Finishes on the left, then click a room or a wall.</p>
          <DialogActions><Button onClick={onClose}>Close</Button><Button variant="primary" onClick={() => { onClose(); editor.setTool('tiles'); }}>Choose Tiles</Button></DialogActions>
        </>
      ) : (
        <>
          <div className="max-h-[60vh] overflow-auto text-sm">
            <table className="w-full">
              <thead><tr className="border-b border-rule">{several && <th className={head}>Floor</th>}{['Place', 'Material', 'Net area', 'Tile size', 'Tiles with spare', 'Boxes'].map((name) => <th key={name} className={head}>{name}</th>)}</tr></thead>
              <tbody>
                {rows.map((row) => {
                  const each = cells(row);
                  return (
                    <tr key={`${row.floorId} ${row.key}`} className="border-b border-rule">
                      {several && <td className={cell}>{each.floor}</td>}
                      <td className={cell}>{each.place}</td>
                      <td className={cell}><span className="flex items-center gap-2"><Swatch material={project.materials[row.materialId]} />{each.material}</span></td>
                      <td className={cell}>{each.area}</td><td className={cell}>{each.size}</td><td className={cell}>{each.tiles}</td><td className={cell}>{each.boxes}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <h3 className="mt-5 mb-1 text-[15px] font-semibold">Totals</h3>
            <ul>
              {[...totals].map(([key, { row, area, tiles }]) => (
                <li key={key} className="flex items-center gap-2 py-1">
                  <Swatch material={project.materials[row.materialId]} />
                  {project.materials[row.materialId]?.name}{row.tile && ` ${cells(row).size}`}: {areaText(area, unit)}{tiles > 0 && `, ${tiles} tiles`}
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-3 text-sm text-ink-soft">Areas leave out doors and windows. Tiles count one whole tile for every cut piece, plus the spare you set. Check them on site before you order.</p>
          <DialogActions><Button onClick={download}>Download as CSV</Button><Button variant="primary" onClick={onClose}>Close</Button></DialogActions>
        </>
      )}
    </Dialog>
  );
}

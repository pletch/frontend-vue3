import { getLocationExport } from "@/api";
import type { ExportFormat } from "@/api";
import moment from "moment";

/** Formats on offer. The labels are names, so they are not translated. */
export const EXPORT_FORMATS: { format: ExportFormat; label: string }[] = [
  { format: "json", label: "JSON" },
  { format: "gpx", label: "GPX" },
  { format: "geojson", label: "GeoJSON" },
  { format: "csv", label: "CSV" },
];

/** One device whose history can be exported. */
export interface ExportTarget {
  user: User;
  device: Device;
}

/**
 * Build a file name saying whose history it holds and for which period.
 *
 * @param target Exported device
 * @param start Start date and time in UTC
 * @param end End date and time in UTC
 * @param format Exported format, used as the extension
 * @returns File name, with the period in local time as shown in the header
 */
export function exportFileName(
  { user, device }: ExportTarget,
  start: string,
  end: string,
  format: ExportFormat
): string {
  const time = (utc: string) =>
    moment.utc(utc).local().format("YYYYMMDD-HHmm");
  const name = ["owntracks", user, device, time(start), time(end)]
    // Characters that are not allowed in file names on every system.
    .map((part) => part.replace(/[\\/:*?"<>|\s]+/g, "-"))
    .join("_");
  return `${name}.${format}`;
}

/**
 * Hand a file to the browser to save.
 *
 * @param blob File contents
 * @param name File name
 */
function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking right away can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * Download the history of each device as a file of its own.
 *
 * The files come from the recorder rather than from the loaded history, which
 * only holds the fields the app reads. They are fetched one after another, as
 * browsers drop downloads that are started all at once.
 *
 * @param targets Devices to export
 * @param start Start date and time in UTC
 * @param end End date and time in UTC
 * @param format Format to export
 */
export async function exportHistory(
  targets: ExportTarget[],
  start: string,
  end: string,
  format: ExportFormat
): Promise<void> {
  for (const target of targets) {
    const { user, device } = target;
    const blob = await getLocationExport(user, device, start, end, format);
    saveFile(blob, exportFileName(target, start, end, format));
  }
}

export const XML_LIMIT = 128 * 1024 * 1024;
export const BIN_LIMIT = 256 * 1024 * 1024;

export function removeVehicleFile(
  vehicle: File | null,
  packages: File[],
  binName?: string,
) {
  return binName === undefined
    ? { vehicle: null, packages: [] as File[] }
    : { vehicle, packages: packages.filter((file) => file.name !== binName) };
}

/** Validate the entire drop before changing the selected vehicle or BINs. */
export function selectVehicleFiles(
  incoming: File[],
  vehicle: File | null,
  packages: File[],
  binsOnly = false,
): { vehicle: File; packages: File[] } {
  const files = incoming.filter((file) => !file.name.startsWith('._'));
  if (!files.length) throw new Error('NO_FILES');
  if (
    files.some(
      (file) => !(binsOnly ? /\.bin$/i : /\.(xml|bin)$/i).test(file.name),
    )
  )
    throw new Error('FILE_TYPE');
  const xml = files.filter((file) => /\.xml$/i.test(file.name));
  if (xml.length > 1) throw new Error('MULTIPLE_XML');
  const selected = xml[0] ?? vehicle;
  if (!selected) throw new Error('VEHICLE_REQUIRED');
  if (selected.size > XML_LIMIT) throw new Error('XML_SIZE');
  // A new XML starts a new package set, even if the filename is unchanged.
  const merged = new Map(
    (xml.length ? [] : packages).map((file) => [file.name.toLowerCase(), file]),
  );
  const seen = new Set<string>();
  for (const file of files.filter((file) => /\.bin$/i.test(file.name))) {
    const key = file.name.toLowerCase();
    if (seen.has(key)) throw new Error('DUPLICATE_BIN');
    seen.add(key);
    merged.set(key, file);
  }
  const next = [...merged.values()];
  if (next.reduce((sum, file) => sum + file.size, 0) > BIN_LIMIT)
    throw new Error('BIN_SIZE');
  return { vehicle: selected, packages: next };
}

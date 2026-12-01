import { ImportError, parseImport, recognizedArchiveFile } from './archive'
import type { SourceFile } from './archive'

const maxBytes = 64 * 1024 * 1024

export async function importFiles(files: File[]) {
  const zips = files.filter(({ name }) => /\.zip$/i.test(name))
  if (zips[0]) {
    if (files.length !== 1) throw new ImportError('mixed')
    return parseImport(await readZip(zips[0]))
  }
  const chosen = files.filter(({ name }) => /\.json$/i.test(name) || recognizedArchiveFile(name))
  if (chosen.reduce((total, file) => total + file.size, 0) > maxBytes) throw new ImportError('oversize')
  return parseImport(await Promise.all(chosen.map(async (file) => ({ name: file.name, text: await file.text() }))))
}

async function readZip(file: File): Promise<SourceFile[]> {
  const { BlobReader, TextWriter, ZipReader } = await import('@zip.js/zip.js')
  const zip = new ZipReader(new BlobReader(file))
  try {
    const entries = (await zip.getEntries()).flatMap((entry) => {
      const name = entry.filename.split('/').pop()
      return !entry.directory && name && recognizedArchiveFile(name)
        && /(?:^|\/)data\/[^/]+$/i.test(entry.filename) ? [{ name, entry }] : []
    })
    if (!entries.length) throw new ImportError('empty-zip')
    if (entries.reduce((total, { entry }) => total + entry.uncompressedSize, 0) > maxBytes) throw new ImportError('oversize')
    const selected: SourceFile[] = []
    for (const { name, entry } of entries) {
      const text = await entry.getData(new TextWriter(), { useWebWorkers: false, checkSignature: true })
      selected.push({ name, text })
    }
    return selected
  } catch (error) {
    if (error instanceof ImportError) throw error
    throw new ImportError('invalid')
  } finally {
    await zip.close()
  }
}

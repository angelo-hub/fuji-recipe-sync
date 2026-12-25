import { beforeEach, describe, expect, it, vi } from 'vitest'

// A fake documents folder: file names under photos/previews, plus one elsewhere.
const fs = vi.hoisted(() => ({ files: new Set<string>(), dirExists: true }))

vi.mock('expo-file-system', () => {
  const ROOT = 'file:///data/user/0/app/files'
  class File {
    constructor(
      readonly parent: string,
      readonly name: string,
    ) {}
    get uri(): string {
      return `${this.parent}/${this.name}`
    }
    delete(): void {
      fs.files.delete(this.uri)
    }
  }
  class Directory {
    readonly uri: string
    constructor(root: string, ...parts: string[]) {
      this.uri = [root, ...parts].join('/')
    }
    get exists(): boolean {
      return fs.dirExists
    }
    list(): (File | Directory)[] {
      return [...fs.files]
        .filter((u) => u.startsWith(`${this.uri}/`))
        .map((u) => {
          const rest = u.slice(this.uri.length + 1)
          return rest.includes('/')
            ? new Directory(this.uri, rest.split('/')[0]!)
            : new File(this.uri, rest)
        })
    }
  }
  return { Directory, File, FileMode: {}, Paths: { document: ROOT } }
})

const { previewName, sweepPreviews } = await import('./previews.ts')

const DIR = 'file:///data/user/0/app/files/photos/previews'
;(globalThis as { __DEV__?: boolean }).__DEV__ = false

describe('previewName', () => {
  it('names only our previews', () => {
    expect(previewName(`${DIR}/1000_23.jpg`)).toBe('1000_23.jpg')
    expect(previewName('file:///storage/emulated/0/DCIM/DSCF0001.RAF')).toBeNull()
    expect(previewName('file:///storage/emulated/0/DCIM/DSCF0001.JPG')).toBeNull()
    expect(previewName('ph://ABC-123/L0/001')).toBeNull()
    expect(previewName(`${DIR}/../photos.json`)).toBeNull()
  })
})

describe('sweepPreviews', () => {
  beforeEach(() => {
    fs.dirExists = true
    fs.files = new Set([
      `${DIR}/a.jpg`,
      `${DIR}/b.jpg`,
      `${DIR}/c.jpg`,
      `${DIR}/nested/d.jpg`,
      'file:///data/user/0/app/files/photos/picked.jpg',
    ])
  })

  it('keeps the previews in use and deletes the rest of the folder', () => {
    const removed = sweepPreviews([
      `${DIR}/a.jpg`,
      'file:///storage/emulated/0/DCIM/DSCF0002.JPG',
      'ph://ABC-123/L0/001',
    ])
    expect(removed).toBe(2)
    expect([...fs.files].sort()).toEqual([
      'file:///data/user/0/app/files/photos/picked.jpg',
      `${DIR}/a.jpg`,
      `${DIR}/nested/d.jpg`,
    ])
  })

  it('matches by name, so a moved documents folder keeps its tags', () => {
    expect(sweepPreviews(['file:///old/container/photos/previews/b.jpg'])).toBe(2)
    expect(fs.files.has(`${DIR}/b.jpg`)).toBe(true)
  })

  it('does nothing without the folder', () => {
    fs.dirExists = false
    expect(sweepPreviews([])).toBe(0)
    expect(fs.files.size).toBe(5)
  })
})

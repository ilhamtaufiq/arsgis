import { describe, expect, it } from 'vitest'
import { projectPaths } from './landingMap'

describe('projectPaths', () => {
  it('memproyeksikan poligon ke dalam viewBox', () => {
    const [d] = projectPaths([
      {
        type: 'Polygon',
        coordinates: [
          [
            [107.0, -6.9],
            [107.1, -6.9],
            [107.1, -6.8],
            [107.0, -6.9],
          ],
        ],
      },
    ])
    expect(d).toMatch(/^M[\d.]+ [\d.]+L/)
    expect(d).toContain('Z')
  })

  it('geometri kosong atau bukan poligon menghasilkan null', () => {
    expect(projectPaths([null, { type: 'Point', coordinates: [107, -6.9] }])).toEqual([null, null])
  })
})

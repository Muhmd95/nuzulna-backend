import { describe, expect, it } from 'vitest';
import { DomainError } from '../../../../../shared/errors/index.js';
import {
  findUnreachableRooms,
  removeNodeFromTourNodes,
  validatePanoramaAspectRatio,
  validateTourGraph,
} from '../domain/tour-validation.js';
import type { TourNode } from '../tours.types.js';

function makeNode(
  id: string,
  links: readonly { node_id: string; yaw: number; pitch: number }[] = [],
): TourNode {
  return {
    id,
    name: `Room ${id}`,
    panorama: `https://cdn.example.test/${id}.webp`,
    thumbnail: `https://cdn.example.test/${id}-thumb.webp`,
    width: 4096,
    height: 2048,
    initial_view: { yaw: 0, pitch: 0 },
    links,
  };
}

describe('tour-validation', () => {
  describe('validateTourGraph', () => {
    it('allows saving a draft with unreachable rooms', () => {
      const nodes = [makeNode('living'), makeNode('kitchen')];
      expect(() => validateTourGraph('draft', 'living', nodes)).not.toThrow();
    });

    it('rejects duplicate node IDs', () => {
      const nodes = [makeNode('living'), makeNode('living')];
      expect(() => validateTourGraph('draft', 'living', nodes)).toThrowError(
        DomainError,
      );
    });

    it('rejects invalid start_node', () => {
      const nodes = [makeNode('living')];
      expect(() =>
        validateTourGraph('draft', 'nonexistent', nodes),
      ).toThrowError(DomainError);
    });

    it('rejects self-links', () => {
      const nodes = [
        makeNode('living', [{ node_id: 'living', yaw: 0, pitch: -10 }]),
      ];
      expect(() => validateTourGraph('draft', 'living', nodes)).toThrowError(
        DomainError,
      );
    });

    it('rejects links pointing to unknown rooms', () => {
      const nodes = [
        makeNode('living', [{ node_id: 'ghost', yaw: 90, pitch: -10 }]),
      ];
      expect(() => validateTourGraph('draft', 'living', nodes)).toThrowError(
        DomainError,
      );
    });

    it('rejects publishing an empty tour', () => {
      expect(() => validateTourGraph('published', null, [])).toThrowError(
        DomainError,
      );
    });

    it('rejects publishing when rooms are unreachable from start_node', () => {
      const nodes = [
        makeNode('living', [{ node_id: 'kitchen', yaw: 90, pitch: -10 }]),
        makeNode('kitchen'),
        makeNode('bedroom'),
      ];
      expect(() =>
        validateTourGraph('published', 'living', nodes),
      ).toThrowError(DomainError);
    });

    it('allows publishing when all rooms are reachable from start_node', () => {
      const nodes = [
        makeNode('living', [{ node_id: 'kitchen', yaw: 90, pitch: -10 }]),
        makeNode('kitchen', [{ node_id: 'bedroom', yaw: 180, pitch: -10 }]),
        makeNode('bedroom'),
      ];
      expect(() =>
        validateTourGraph('published', 'living', nodes),
      ).not.toThrow();
    });
  });

  describe('findUnreachableRooms', () => {
    it('returns unreachable room IDs via BFS', () => {
      const nodes = [
        makeNode('living', [{ node_id: 'kitchen', yaw: 90, pitch: -10 }]),
        makeNode('kitchen'),
        makeNode('bathroom'),
      ];
      expect(findUnreachableRooms('living', nodes)).toEqual(['bathroom']);
    });
  });

  describe('validatePanoramaAspectRatio', () => {
    it('accepts 2:1 and ratios within 1.9..2.1', () => {
      expect(() => validatePanoramaAspectRatio(4096, 2048)).not.toThrow();
      expect(() => validatePanoramaAspectRatio(1900, 1000)).not.toThrow();
      expect(() => validatePanoramaAspectRatio(2100, 1000)).not.toThrow();
    });

    it('rejects non-2:1 ratios and non-positive dimensions', () => {
      expect(() => validatePanoramaAspectRatio(1920, 1080)).toThrowError(
        DomainError,
      );
      expect(() => validatePanoramaAspectRatio(0, 2048)).toThrowError(
        DomainError,
      );
    });
  });

  describe('removeNodeFromTourNodes', () => {
    it('removes the target node and strips incoming links to it', () => {
      const nodes = [
        makeNode('living', [
          { node_id: 'kitchen', yaw: 90, pitch: -10 },
          { node_id: 'bedroom', yaw: 270, pitch: -10 },
        ]),
        makeNode('kitchen', [{ node_id: 'living', yaw: 270, pitch: -10 }]),
        makeNode('bedroom'),
      ];

      const result = removeNodeFromTourNodes(nodes, 'kitchen');
      expect(result).toHaveLength(2);
      expect(result[0]?.links).toEqual([
        { node_id: 'bedroom', yaw: 270, pitch: -10 },
      ]);
    });
  });
});

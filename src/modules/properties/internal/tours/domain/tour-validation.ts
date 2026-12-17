import type { tour_status } from '../../../../../generated/prisma/enums.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { TourNode } from '../tours.types.js';

const MIN_PANORAMA_ASPECT_RATIO = 1.9;
const MAX_PANORAMA_ASPECT_RATIO = 2.1;

/**
 * Validates the virtual tour room graph.
 * Enforces structural integrity for all saves and full reachability when publishing.
 */
export function validateTourGraph(
  status: tour_status,
  startNode: string | null,
  nodes: readonly TourNode[],
): void {
  const nodeIds = new Set<string>();
  for (const node of nodes) {
    if (nodeIds.has(node.id)) {
      throw DomainError.validation(
        'TOUR_DUPLICATE_NODE_ID',
        `Duplicate room node ID "${node.id}".`,
        { field: 'nodes' },
      );
    }
    nodeIds.add(node.id);
  }

  if (startNode !== null && !nodeIds.has(startNode)) {
    throw DomainError.validation(
      'TOUR_INVALID_START_NODE',
      `Start room "${startNode}" does not exist in tour nodes.`,
      { field: 'start_node' },
    );
  }

  for (const node of nodes) {
    for (const link of node.links) {
      if (link.node_id === node.id) {
        throw DomainError.validation(
          'TOUR_SELF_LINK',
          `Room "${node.id}" cannot link to itself.`,
          { nodeId: node.id },
        );
      }
      if (!nodeIds.has(link.node_id)) {
        throw DomainError.validation(
          'TOUR_INVALID_LINK_TARGET',
          `Room "${node.id}" links to unknown room "${link.node_id}".`,
          { nodeId: node.id, targetNodeId: link.node_id },
        );
      }
    }
  }

  if (status === 'published') {
    if (nodes.length === 0) {
      throw DomainError.validation(
        'TOUR_EMPTY_ON_PUBLISH',
        'A published virtual tour must contain at least one room.',
        { field: 'nodes' },
      );
    }
    if (startNode === null) {
      throw DomainError.validation(
        'TOUR_INVALID_START_NODE',
        'A published virtual tour must specify a start_node.',
        { field: 'start_node' },
      );
    }

    const unreachable = findUnreachableRooms(startNode, nodes);
    if (unreachable.length > 0) {
      throw DomainError.validation(
        'TOUR_UNREACHABLE_ROOMS',
        `All rooms must be reachable from the start room. Unreachable: ${unreachable.join(', ')}.`,
        { unreachable },
      );
    }
  }
}

/**
 * Returns IDs of rooms that cannot be reached from `startNode` via BFS over outgoing links.
 */
export function findUnreachableRooms(
  startNode: string,
  nodes: readonly TourNode[],
): string[] {
  const byId = new Map<string, TourNode>();
  for (const node of nodes) {
    byId.set(node.id, node);
  }

  const visited = new Set<string>();
  const queue: string[] = [];

  if (byId.has(startNode)) {
    visited.add(startNode);
    queue.push(startNode);
  }

  while (queue.length > 0) {
    const currentId = queue.shift();
    if (currentId === undefined) {
      continue;
    }
    const current = byId.get(currentId);
    if (!current) {
      continue;
    }
    for (const link of current.links) {
      if (!visited.has(link.node_id) && byId.has(link.node_id)) {
        visited.add(link.node_id);
        queue.push(link.node_id);
      }
    }
  }

  return nodes.filter((node) => !visited.has(node.id)).map((node) => node.id);
}

/**
 * Ensures an uploaded panorama has an equirectangular ~2:1 aspect ratio.
 */
export function validatePanoramaAspectRatio(
  width: number,
  height: number,
): void {
  if (height <= 0 || width <= 0) {
    throw DomainError.validation(
      'INVALID_PANORAMA_ASPECT_RATIO',
      'Panorama image must have positive dimensions.',
    );
  }

  const ratio = width / height;
  if (ratio < MIN_PANORAMA_ASPECT_RATIO || ratio > MAX_PANORAMA_ASPECT_RATIO) {
    throw DomainError.validation(
      'INVALID_PANORAMA_ASPECT_RATIO',
      'This does not look like a full 360° panorama (it should be twice as wide as it is tall).',
      { width, height },
    );
  }
}

/**
 * Removes a room node and strips any links pointing to it from remaining rooms.
 */
export function removeNodeFromTourNodes(
  nodes: readonly TourNode[],
  nodeId: string,
): TourNode[] {
  return nodes
    .filter((node) => node.id !== nodeId)
    .map((node) => ({
      ...node,
      links: node.links.filter((link) => link.node_id !== nodeId),
    }));
}

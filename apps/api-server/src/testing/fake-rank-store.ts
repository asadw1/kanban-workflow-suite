/**
 * @file fake-rank-store.ts
 * @description In-memory {@link RankStore} for unit tests. Mirrors the contract the Prisma store
 * must honour: scoped lookups, exclusion of the moved item, and an atomic respread that keeps
 * the current order and breaks ties by id. Excluded from coverage (test support).
 */
import { compareRanks } from "shared-types";
import type { OrderScope, RankStore } from "@/services/ordering/ordering.types";

/** One stored item. */
export interface FakeRankedItem {
  id: string;
  position: string;
}

/** Builds the map key for a scope. */
function key(scope: OrderScope): string {
  return `${scope.entity}:${scope.parentId}`;
}

/** In-memory store; seed it with {@link FakeRankStore.seed}. */
export class FakeRankStore implements RankStore {
  private readonly lists = new Map<string, FakeRankedItem[]>();

  /** Replaces the items of a scope. */
  seed(scope: OrderScope, items: FakeRankedItem[]): void {
    this.lists.set(
      key(scope),
      items.map((item) => ({ ...item })),
    );
  }

  /** Items of a scope in display order (position, then id). */
  ordered(scope: OrderScope): FakeRankedItem[] {
    return [...(this.lists.get(key(scope)) ?? [])].sort(
      (a, b) => compareRanks(a.position, b.position) || a.id.localeCompare(b.id),
    );
  }

  async hasSiblingAt(scope: OrderScope, position: string, excludeId: string): Promise<boolean> {
    return this.ordered(scope).some((item) => item.id !== excludeId && item.position === position);
  }

  async nextPositionAfter(
    scope: OrderScope,
    position: string,
    excludeId: string,
  ): Promise<string | null> {
    const next = this.ordered(scope).find(
      (item) => item.id !== excludeId && compareRanks(item.position, position) > 0,
    );
    return next?.position ?? null;
  }

  async respread(scope: OrderScope, spread: (count: number) => string[]): Promise<number> {
    const items = this.ordered(scope);
    const positions = spread(items.length);
    const rewritten = items.map((item, index) => ({
      id: item.id,
      position: positions[index] ?? "",
    }));
    this.lists.set(key(scope), rewritten);
    return rewritten.length;
  }
}

/**
 * @file prisma-rank-store.ts
 * @description PostgreSQL implementation of the {@link RankStore} port for boards, columns and
 * cards. Uses parameterised raw SQL because the three tables differ only by name and parent
 * column, which keeps one implementation (Open/Closed) instead of three near-copies.
 *
 * Ordering invariants: every query is scoped to one parent, positions compare under the
 * columns' binary `"C"` collation (so SQL order equals client Lexorank order), and ties are
 * broken by id so results are deterministic.
 *
 * Security note: table and column names are interpolated with `Prisma.raw`, so they come only
 * from the fixed {@link TABLES} map keyed by the validated entity enum, never from input. Every
 * value goes through a bound parameter.
 */
import { Prisma, type PrismaClient } from "database";
import type { OrderScope, OrderedEntity, RankStore } from "@/services/ordering/ordering.types";

/** Subset of Prisma the store needs. */
export type RankPrisma = Pick<PrismaClient, "$queryRaw" | "$transaction">;

/** Table and parent column of an ordered entity. */
interface TableInfo {
  table: Prisma.Sql;
  parentColumn: Prisma.Sql;
}

/** Fixed identifiers per entity; the only place raw SQL names are defined. */
const TABLES: Readonly<Record<OrderedEntity, TableInfo>> = {
  board: { table: Prisma.raw('"Board"'), parentColumn: Prisma.raw('"workspaceId"') },
  column: { table: Prisma.raw('"Column"'), parentColumn: Prisma.raw('"boardId"') },
  card: { table: Prisma.raw('"Card"'), parentColumn: Prisma.raw('"columnId"') },
};

/** Prisma-backed {@link RankStore}. */
export class PrismaRankStore implements RankStore {
  /** @param prisma - Injected client (only raw queries and transactions are used). */
  constructor(private readonly prisma: RankPrisma) {}

  /** @inheritdoc */
  async hasSiblingAt(scope: OrderScope, position: string, excludeId: string): Promise<boolean> {
    const { table, parentColumn } = TABLES[scope.entity];
    const rows = await this.prisma.$queryRaw<unknown[]>(Prisma.sql`
      SELECT 1 FROM ${table}
      WHERE ${parentColumn} = ${scope.parentId}
        AND "position" = ${position}
        AND "id" <> ${excludeId}
      LIMIT 1`);
    return rows.length > 0;
  }

  /** @inheritdoc */
  async nextPositionAfter(
    scope: OrderScope,
    position: string,
    excludeId: string,
  ): Promise<string | null> {
    const { table, parentColumn } = TABLES[scope.entity];
    const rows = await this.prisma.$queryRaw<{ position: string }[]>(Prisma.sql`
      SELECT "position" FROM ${table}
      WHERE ${parentColumn} = ${scope.parentId}
        AND "position" > ${position}
        AND "id" <> ${excludeId}
      ORDER BY "position" ASC, "id" ASC
      LIMIT 1`);
    return rows[0]?.position ?? null;
  }

  /**
   * Rewrites every child of the scope in one transaction.
   *
   * The children are selected `FOR UPDATE`, so a concurrent move of one of them waits for the
   * rewrite instead of being lost or interleaved. The rewrite is a single `UPDATE ... FROM
   * unnest(...)`, so it costs one round trip however long the list is. `updatedAt` is left
   * untouched on purpose: a background rebalance is not a user edit and must not make
   * optimistic-concurrency checks on cards fail.
   *
   * @inheritdoc
   */
  async respread(scope: OrderScope, spread: (count: number) => string[]): Promise<number> {
    const { table, parentColumn } = TABLES[scope.entity];
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT "id" FROM ${table}
        WHERE ${parentColumn} = ${scope.parentId}
        ORDER BY "position" ASC, "id" ASC
        FOR UPDATE`);
      if (rows.length === 0) return 0;

      const ids = rows.map((row) => row.id);
      const positions = spread(ids.length);
      await tx.$executeRaw(Prisma.sql`
        UPDATE ${table} AS target
        SET "position" = rewritten."position"
        FROM unnest(${ids}::text[], ${positions}::text[]) AS rewritten("id", "position")
        WHERE target."id" = rewritten."id"`);
      return ids.length;
    });
  }
}

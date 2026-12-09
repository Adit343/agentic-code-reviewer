// The installed @types/node (v20) predates node:sqlite. Delete this file after upgrading to @types/node 24.
declare module 'node:sqlite' {
  type SqlValue = string | number | bigint | Uint8Array | null;
  interface StatementSync {
    get(...params: SqlValue[]): Record<string, SqlValue> | undefined;
    all(...params: SqlValue[]): Record<string, SqlValue>[];
    run(...params: SqlValue[]): { changes: number | bigint };
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }
}

import type { SQLQueryBindings, Statement } from "bun:sqlite";
import { ApiError } from "./http.ts";

function databaseError(operation: string, cause: unknown): ApiError {
  return new ApiError(500, "database_error", "Database operation failed", {
    cause: new Error(`[db] ${operation}`, { cause }),
    expose: false,
  });
}

export function dbGet<Row, Params extends SQLQueryBindings[]>(
  statement: Statement<Row, Params>,
  operation: string,
  ...params: Params
): Row | null {
  try {
    return statement.get(...params);
  } catch (error) {
    throw databaseError(operation, error);
  }
}

export function dbAll<Row, Params extends SQLQueryBindings[]>(
  statement: Statement<Row, Params>,
  operation: string,
  ...params: Params
): Row[] {
  try {
    return statement.all(...params);
  } catch (error) {
    throw databaseError(operation, error);
  }
}

export function dbRun<Row, Params extends SQLQueryBindings[]>(
  statement: Statement<Row, Params>,
  operation: string,
  ...params: Params
) {
  try {
    return statement.run(...params);
  } catch (error) {
    throw databaseError(operation, error);
  }
}

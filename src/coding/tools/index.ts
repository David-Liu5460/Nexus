import type { Tool } from "../../foundation/index.ts";
import { bashTool } from "./bash-tool.ts";
import {
  fileInfoTool,
  mkdirTool,
  movePathTool,
  readFileTool,
  strReplaceTool,
  writeFileTool,
} from "./file-tools.ts";
import {
  globSearchTool,
  grepSearchTool,
  listFilesTool,
} from "./search-tools.ts";
import { createTodoTool } from "./todo-tool.ts";

export {
  bashTool,
  fileInfoTool,
  mkdirTool,
  movePathTool,
  readFileTool,
  strReplaceTool,
  writeFileTool,
  globSearchTool,
  grepSearchTool,
  listFilesTool,
  createTodoTool,
};
export { globToRegExp } from "./search-tools.ts";
export type { TodoItem } from "./todo-tool.ts";

/** The default coding tool set. A fresh todo tool is created per call. */
export function codingTools(): Tool[] {
  return [
    bashTool,
    fileInfoTool,
    listFilesTool,
    globSearchTool,
    grepSearchTool,
    mkdirTool,
    movePathTool,
    readFileTool,
    writeFileTool,
    strReplaceTool,
    createTodoTool(),
  ];
}

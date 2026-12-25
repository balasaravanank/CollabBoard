/** Table: a plain data table with a header row, a caption and a horizontal scroll when it overflows. */
import type { ReactNode } from "react";

export interface Column<Row> {
  key: string;
  header: string;
  align?: "start" | "end";
  render: (row: Row) => ReactNode;
}

export function Table<Row>({ caption, columns, rows, getKey, empty }: { caption: string; columns: Array<Column<Row>>; rows: Row[]; getKey: (row: Row) => string; empty?: ReactNode }) {
  if (rows.length === 0 && empty) return <>{empty}</>;
  return (
    <div className="ui-table-wrap">
      <table className="ui-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" data-align={column.align ?? "start"}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={getKey(row)}>
              {columns.map((column) => (
                <td key={column.key} data-align={column.align ?? "start"}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

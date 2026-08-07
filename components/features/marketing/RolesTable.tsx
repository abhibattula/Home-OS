/**
 * The five roles, and what each one is allowed to see (T079).
 *
 * A real table, because this is real tabular information and a grid of cards
 * would make it harder to compare the rows — which is the only reason to show
 * it. Straight from USER_MANUAL.md §4.1.
 */
const ROLES: Array<[string, string]> = [
  ["Owner", "Everything on their properties, finances included."],
  ["Manager", "The same, minus deleting a property or transferring it."],
  [
    "Tenant",
    "Their unit. Their lease, their requests, their messages — never the money, never the neighbour.",
  ],
  ["Family", "Shared home information: tasks, appliances, shared documents."],
  [
    "Contractor",
    "Only the jobs assigned to them, and the conversation about those jobs.",
  ],
];

export function RolesTable() {
  return (
    <table className="mt-9 w-full border-collapse text-left">
      <caption className="sr-only">
        HomeOS roles and what each role can see
      </caption>
      <tbody>
        {ROLES.map(([role, sees]) => (
          <tr key={role} className="border-t border-espresso/12 align-baseline">
            <th
              scope="row"
              className="w-[6.5rem] py-3.5 pr-3 text-[0.9rem] font-medium whitespace-nowrap text-espresso sm:w-[9rem] sm:text-[0.95rem]"
            >
              {role}
            </th>
            <td className="py-3.5 text-[0.9rem] leading-relaxed text-espresso/75 sm:text-[0.95rem]">
              {sees}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

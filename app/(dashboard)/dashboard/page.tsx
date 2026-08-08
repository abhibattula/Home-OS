import { listManagedProperties } from "@/lib/db/properties";
import { NewPropertyDialog } from "@/components/features/properties/NewPropertyDialog";
import { PropertyCard } from "@/components/features/properties/PropertyCard";
import { planForProperty } from "@/components/features/properties/property-plan";
import { FloorPlan } from "@/components/features/shared/FloorPlan";
import { Button } from "@/components/ui/button";

/**
 * Cross-property dashboard (T024, drawn in T081): one card per managed
 * property, each carrying a floor plan generated from that property's real
 * rooms or units.
 *
 * The grid is this page's one moment: the cards come on in a stagger, the way a
 * house lights up. It is CSS (`.lights-on` in app/globals.css), the keyframe
 * declares only a `from` so the base state is the finished card, and
 * `prefers-reduced-motion` turns it off with a single rule.
 *
 * With no properties at all the page draws an empty envelope — a building
 * nobody has described yet, which is exactly what an account with no properties
 * is. It is the same component, the same line weights, and the only honest
 * picture available before there is anything to draw.
 */
export default async function DashboardPage() {
  const properties = await listManagedProperties();

  if (properties.length === 0) {
    return (
      <div className="mx-auto grid max-w-xl gap-6 py-4">
        <div className="rounded-xl bg-card ring-1 ring-foreground/10">
          <div className="overflow-hidden rounded-t-xl border-b border-foreground/10 bg-plaster px-4 pt-4">
            <FloorPlan
              id="dashboard-empty"
              plan={planForProperty({ mode: "home", parts: [] })}
              tone="brass"
              quiet
              label="An empty building outline: no properties have been added to this account yet"
              className="w-full"
            />
          </div>
          <div className="px-5 py-6 text-center sm:px-8 sm:py-8">
            <h1 className="font-heading text-xl font-semibold tracking-tight">
              Nothing drawn yet
            </h1>
            <p className="mx-auto mt-2 max-w-[46ch] text-sm text-muted-foreground">
              Start with a property — the home you live in, or one you rent out.
              Rooms, units, people, paperwork, money and every reminder hang off
              it, and this outline fills in as you describe it.
            </p>
            <div className="mt-6">
              <NewPropertyDialog
                trigger={<Button size="lg">Add your first property</Button>}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Your properties
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Everything with a roof, in one place.
          </p>
        </div>
        <NewPropertyDialog />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {properties.map((property, index) => (
          <PropertyCard
            key={property.id}
            property={property}
            index={index}
          />
        ))}
      </div>
    </div>
  );
}

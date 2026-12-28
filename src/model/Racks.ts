/*				RACKS.TS
    The racks of a scene (Documentation/RACK-SPEC.md): ordered lists of Faust modules, side by side from left to right, all
    as high as the tallest of them. Pure: no DOM, no Web Audio.

    A module is in one rack at most (K1), without holes (K3), and has no place but its rank (K4): rackLayout computes it
    from the natural sizes of the modules. A rack changes neither the sound nor the cables.
*/

import type { ModuleId } from "./Patch";

export interface RackState {
    id: string;
    x: number;                      // its top left corner on the stage
    y: number;
    modules: ModuleId[];
}

export interface Size {
    width: number;
    height: number;
}

// In pixels of the stage.
export const RACK = {
    height: 480,                    // the least height of the modules
    rail: 16,                       // above and below them
    post: 22,                       // on their left and on their right
    free: 70,                       // after the last module, where one can be put
    empty: 300,                     // the same, of a rack without modules
};

export interface RackLayout {
    height: number;                                             // of the modules
    frame: { x: number; y: number; width: number; height: number };
    places: Array<{ id: ModuleId; x: number; y: number; width: number }>;
    free: { x: number; width: number };                         // the free place
}

// The places of the modules of a rack; `sizeOf`: the natural size of a module.
export function rackLayout(rack: RackState, sizeOf: (id: ModuleId) => Size): RackLayout {
    const sizes = rack.modules.map(sizeOf);
    const height = Math.max(RACK.height, ...sizes.map((s) => s.height));
    let x = rack.x + RACK.post;
    const places = rack.modules.map((id, i) => {
        const place = { id, x, y: rack.y + RACK.rail, width: sizes[i].width };
        x += sizes[i].width;
        return place;
    });
    const free = { x, width: places.length > 0 ? RACK.free : RACK.empty };
    return { height, places, free, frame: { x: rack.x, y: rack.y, width: free.x + free.width + RACK.post - rack.x, height: height + 2 * RACK.rail } };
}

// The rank modules put at x would have: after those whose middle is on the left of x. Those being moved, `moving`, keep
// their place in the layout, but are not counted.
export function slotAt(layout: RackLayout, x: number, moving: Set<ModuleId> = new Set()): number {
    return layout.places.filter((p) => !moving.has(p.id) && p.x + p.width / 2 < x).length;
}

// Where a slot is: after the module that would come before it.
export function slotX(layout: RackLayout, slot: number, moving: Set<ModuleId> = new Set()): number {
    const before = layout.places.filter((p) => !moving.has(p.id))[slot - 1];
    return before ? before.x + before.width : layout.frame.x + RACK.post;
}

export class Racks {
    private fRacks: RackState[] = [];
    private fNext = 1;
    private fListeners = new Set<() => void>();

    subscribe(listener: () => void): () => void {
        this.fListeners.add(listener);
        return () => { this.fListeners.delete(listener); };
    }

    private changed(): void {
        this.fListeners.forEach((listener) => listener());
    }

    // Copies: a rack is changed by the methods below.
    list(): RackState[] {
        return this.fRacks.map((r) => ({ ...r, modules: [...r.modules] }));
    }

    get(id: string): RackState | undefined {
        return this.list().find((r) => r.id == id);
    }

    rackOf(module: ModuleId): RackState | undefined {
        return this.list().find((r) => r.modules.includes(module));
    }

    // A new rack with these modules, taken from the racks they are in.
    create(x: number, y: number, modules: ModuleId[] = []): RackState {
        while (this.fRacks.some((r) => r.id == "r" + this.fNext)) this.fNext++;
        const rack: RackState = { id: "r" + this.fNext++, x, y, modules: [...new Set(modules)] };
        this.take(rack.modules);
        this.fRacks.push(rack);
        this.changed();
        return { ...rack, modules: [...rack.modules] };
    }

    // Puts modules in a rack at a rank, counted without them; taken from the racks they are in.
    insert(id: string, slot: number, modules: ModuleId[]): void {
        const rack = this.fRacks.find((r) => r.id == id);
        const added = [...new Set(modules)];
        if (!rack || added.length == 0) return;
        this.take(added);
        rack.modules.splice(Math.max(0, Math.min(rack.modules.length, slot)), 0, ...added);
        this.changed();
    }

    // Modules out of their racks (moved out, or removed from the scene).
    remove(modules: ModuleId[]): void {
        if (this.take(modules)) this.changed();
    }

    move(id: string, x: number, y: number): void {
        const rack = this.fRacks.find((r) => r.id == id);
        if (!rack || (rack.x == x && rack.y == y)) return;
        rack.x = x;
        rack.y = y;
        this.changed();
    }

    // The rack only: its modules stay on the stage.
    dissolve(id: string): void {
        const before = this.fRacks.length;
        this.fRacks = this.fRacks.filter((r) => r.id != id);
        if (this.fRacks.length != before) this.changed();
    }

    // All the racks at once: a scene opened, an undo.
    replace(racks: RackState[]): void {
        if (JSON.stringify(racks) == JSON.stringify(this.fRacks)) return;
        this.fRacks = racks.map((r) => ({ id: r.id, x: r.x, y: r.y, modules: [...r.modules] }));
        this.changed();
    }

    private take(modules: ModuleId[]): boolean {
        const out = new Set(modules);
        let taken = false;
        for (const rack of this.fRacks) {
            const kept = rack.modules.filter((m) => !out.has(m));
            taken ||= kept.length != rack.modules.length;
            rack.modules = kept;
        }
        return taken;
    }
}

// The racks of a file, whose modules get other ids on the stage (`idOf`): what cannot be placed is left out and told.
export function adoptRacks(racks: RackState[], idOf: (id: ModuleId) => ModuleId | undefined, warnings: string[]): RackState[] {
    const placed = new Set<ModuleId>(), ids = new Set<string>();
    return racks.filter((rack) => {
        if (!ids.has(rack.id)) { ids.add(rack.id); return true; }
        warnings.push(`rack ${rack.id}: two racks have this id, the second is dropped`);
        return false;
    }).map((rack) => ({
        ...rack,
        modules: rack.modules.flatMap((m) => {
            const id = idOf(m);
            if (id === undefined || placed.has(id)) {
                warnings.push(`rack ${rack.id}: module ${m} ${id === undefined ? "unknown" : "already in a rack"}, left out`);
                return [];
            }
            placed.add(id);
            return [id];
        }),
    }));
}

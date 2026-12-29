/*				RACKS.TS
    The racks of a scene (Documentation/RACK-SPEC.md): ordered lists of Faust modules, side by side from left to right, all
    as high as the tallest of them. Pure: no DOM, no Web Audio.

    A module is in one rack at most (K1), without holes (K3), and has no place but its rank (K4): rackLayout computes it
    from the natural sizes of the modules. A rack changes neither the sound nor the cables.

    A rack has a name, unique in the scene, and presets: the settings of its modules, recalled together. A preset knows
    neither the cables nor the modules added after it.
*/

import type { ModuleId } from "./Patch";

// The settings of the modules of a rack: by module, by address of the widget.
export interface RackPreset {
    name: string;
    values: Record<ModuleId, Record<string, number>>;
}

export interface RackState {
    id: string;
    name: string;
    x: number;                      // its top left corner on the stage
    y: number;
    modules: ModuleId[];
    presets?: RackPreset[];         // absent without any
    preset?: string;                // the name of the last one recalled or saved
    on?: boolean;                   // false: stopped; absent when it runs
}

export interface Size {
    width: number;
    height: number;
}

// In pixels of the stage.
export const RACK = {
    height: 480,                    // the least height of the modules
    bar: 34,                        // the title bar, above them
    rail: 16,                       // below them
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
        const place = { id, x, y: rack.y + RACK.bar, width: sizes[i].width };
        x += sizes[i].width;
        return place;
    });
    const free = { x, width: places.length > 0 ? RACK.free : RACK.empty };
    return { height, places, free, frame: { x: rack.x, y: rack.y, width: free.x + free.width + RACK.post - rack.x, height: RACK.bar + height + RACK.rail } };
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

const copyOf = (r: RackState): RackState => ({
    id: r.id, name: r.name, x: r.x, y: r.y, modules: [...r.modules],
    ...(r.presets && r.presets.length > 0 ? { presets: r.presets.map((p) => ({ name: p.name, values: Object.fromEntries(Object.entries(p.values).map(([m, v]) => [m, { ...v }])) })) } : {}),
    ...(r.preset !== undefined && r.presets?.some((p) => p.name == r.preset) ? { preset: r.preset } : {}),
    ...(r.on === false ? { on: false } : {}),
});

// A name not taken yet: "Bass", "Bass 2"…
export function freeName(name: string, taken: string[]): string {
    if (!taken.includes(name)) return name;
    const base = name.replace(/ \d+$/, "");
    for (let n = 2; ; n++) if (!taken.includes(`${base} ${n}`)) return `${base} ${n}`;
}

// "Rack 1", "Preset 1"…: the first one not taken.
export function numberedName(kind: string, taken: string[]): string {
    for (let n = 1; ; n++) if (!taken.includes(`${kind} ${n}`)) return `${kind} ${n}`;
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
        return this.fRacks.map(copyOf);
    }

    get(id: string): RackState | undefined {
        return this.list().find((r) => r.id == id);
    }

    rackOf(module: ModuleId): RackState | undefined {
        return this.list().find((r) => r.modules.includes(module));
    }

    // A new rack with these modules, taken from the racks they are in; `from`: the name and the presets of another one, stopped or not.
    create(x: number, y: number, modules: ModuleId[] = [], from: Partial<Pick<RackState, "name" | "presets" | "preset" | "on">> = {}): RackState {
        while (this.fRacks.some((r) => r.id == "r" + this.fNext)) this.fNext++;
        const names = this.fRacks.map((r) => r.name);
        const name = from.name ? freeName(from.name, names) : numberedName("Rack", names);
        const rack = copyOf({ ...from, id: "r" + this.fNext++, name, x, y, modules: [...new Set(modules)] });
        this.take(rack.modules);
        this.fRacks.push(rack);
        this.changed();
        return copyOf(rack);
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

    // Renames a rack (a name already taken is numbered); an empty name changes nothing.
    rename(id: string, name: string): void {
        const rack = this.fRacks.find((r) => r.id == id);
        name = name.trim();
        if (!rack || !name || name == rack.name) return;
        rack.name = freeName(name, this.fRacks.filter((r) => r != rack).map((r) => r.name));
        this.changed();
    }

    // Stops a rack, or starts it again.
    turn(id: string, on: boolean): void {
        const rack = this.fRacks.find((r) => r.id == id);
        if (!rack || (rack.on !== false) == on) return;
        if (on) delete rack.on; else rack.on = false;
        this.changed();
    }

    // The modules of the stopped racks: module -> rack.
    stopped(): Map<ModuleId, string> {
        return new Map(this.fRacks.filter((r) => r.on === false).flatMap((r) => r.modules.map((m) => [m, r.id] as const)));
    }

    // The presets of a rack, and the current one.
    setPresets(id: string, presets: RackPreset[], preset?: string): void {
        const i = this.fRacks.findIndex((r) => r.id == id);
        if (i < 0) return;
        const next = copyOf({ ...this.fRacks[i], presets, preset });
        if (JSON.stringify(next) == JSON.stringify(this.fRacks[i])) return;
        this.fRacks[i] = next;
        this.changed();
    }

    // A module removed from the scene: out of its rack, and of the presets.
    forget(module: ModuleId): void {
        let known = this.take([module]);
        for (const rack of this.fRacks) for (const preset of rack.presets ?? []) {
            known ||= module in preset.values;
            delete preset.values[module];
        }
        if (known) this.changed();
    }

    // The rack only: its modules stay on the stage.
    dissolve(id: string): void {
        const before = this.fRacks.length;
        this.fRacks = this.fRacks.filter((r) => r.id != id);
        if (this.fRacks.length != before) this.changed();
    }

    // All the racks at once: a scene opened, an undo.
    replace(racks: RackState[]): void {
        if (JSON.stringify(racks.map(copyOf)) == JSON.stringify(this.fRacks)) return;
        this.fRacks = racks.map(copyOf);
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
    }).map((rack) => copyOf({
        ...rack,
        ...(rack.presets ? { presets: rack.presets.map((p) => ({ name: p.name, values: Object.fromEntries(Object.entries(p.values).flatMap(([m, v]) => { const id = idOf(m); return id === undefined ? [] : [[id, v]]; })) })) } : {}),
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

// The presets of racks whose module `id` has other addresses (its group renamed).
export function readdressPresets(racks: RackState[], id: ModuleId, readdress: (address: string) => string): RackState[] {
    return racks.map((r) => copyOf({
        ...r,
        presets: r.presets?.map((p) => id in p.values ? { name: p.name, values: { ...p.values, [id]: Object.fromEntries(Object.entries(p.values[id]).map(([a, v]) => [readdress(a), v])) } } : p),
    }));
}

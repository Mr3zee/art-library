/** The same object with other values for some of its members. The views of the client have their members on the prototype, so a copy would lose them. */
export const change = <T extends object>(view: T, values: Partial<T>): T => Object.create(view, Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value, enumerable: true }]))) as T

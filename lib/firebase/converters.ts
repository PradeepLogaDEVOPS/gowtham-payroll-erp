export function createConverter<T extends { id?: string }>() {
  return {
    toFirestore(data: T): Record<string, any> {
      const rest: any = { ...data };
      delete rest.id;
      return rest;
    },
    fromFirestore(snapshot: any): T {
      return { id: snapshot.id, ...snapshot.data?.() } as T;
    },
  };
}

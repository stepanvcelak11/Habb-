/** Malá písmena bez diakritiky – stejné pravidlo jako private.search_form v databázi. */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Alerts are shared by both areas in the database. Inventory alerts are tagged source 'item' (or point at an
// inventory item); kitchen ones are 'mess', 'staff' or 'order'. Demo data has no source, only an item id.
export const isInventoryAlert = (a) => a.source === 'item'
  || (Boolean(a.item) && !a.messItem)
  || (!a.source && Boolean(a.item_id) && !/^mess/i.test(a.issue_type || ''));
// The populated item (live server) or just its id (demo data).
export const alertItemId = (a) => (a.item && typeof a.item === 'object' ? a.item._id : a.item) || a.item_id || null;

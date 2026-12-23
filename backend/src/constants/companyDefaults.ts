/** Units every new company starts with (it can add, rename or deactivate them). */
export const DEFAULT_UNITS: ReadonlyArray<readonly [name: string, abbreviation: string]> = [
  ['Piece', 'PC'], ['Meter', 'M'], ['Box', 'BOX'], ['Pack', 'PACK'], ['Roll', 'ROLL'], ['Set', 'SET'], ['Pair', 'PAIR'],
  ['Bundle', 'BDL'], ['Carton', 'CTN'], ['Bag', 'BAG'], ['Sheet', 'SHT'], ['Kilogram', 'KG'], ['Litre', 'L'],
];

export const DEFAULT_WAREHOUSE_NAME = 'Main Store';

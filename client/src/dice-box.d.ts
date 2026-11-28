// @3d-dice/dice-box ships no type declarations: DiceTray.tsx narrows it to the few calls it makes.
declare module '@3d-dice/dice-box' {
  const DiceBox: new (config: Record<string, unknown>) => unknown;
  export default DiceBox;
}
declare module '@3d-dice/dice-box/dist/style.css';

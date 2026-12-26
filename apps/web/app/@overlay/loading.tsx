/**
 * Nothing for a link to a page that opens in no panel: its own skeleton does not wait for this empty slot. Each page in the
 * panel has this once more beside it. That way its scripts come with what a <PanelLink> loads ahead, and the next buyer in
 * the same panel begins with a skeleton again.
 */
export { OverlayWaiting as default } from "../../components/shell/overlay-frame";

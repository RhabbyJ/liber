/** "Write to help@liber.example." with an address one can press. */
export function Words({ text }: { text: string }) {
  const [before = "", address, after] = text.split(/([^\s@]+@[^\s@]+\.\w+)/);
  return address ? <>{before}<a className="link" href={`mailto:${address}`}>{address}</a>{after}</> : text;
}

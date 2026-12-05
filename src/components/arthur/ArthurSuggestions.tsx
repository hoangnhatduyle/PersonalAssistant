type Props = {
  suggestions: readonly string[];
  onAsk: (text: string) => void;
};

/** The few fixed things worth asking from the page on screen. */
export function ArthurSuggestions({ suggestions, onAsk }: Props) {
  return (
    <div role="group" aria-label="Suggestions" className="flex flex-wrap gap-2">
      {suggestions.map((suggestion) => (
        <button
          key={suggestion}
          type="button"
          onClick={() => onAsk(suggestion)}
          className="rounded-full border border-panel-border bg-panel px-3 py-1.5 text-left text-xs text-text-primary transition-colors hover:border-accent-teal/60"
        >
          {suggestion}
        </button>
      ))}
    </div>
  );
}

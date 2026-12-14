import { useState, useRef, useEffect, ReactNode } from 'react';
import { geocodeLocations } from '../services/api';
import { GeocodeResult } from '../types';

interface Props {
  label: string;
  value: string;
  displayValue?: string;
  onChange: (value: string, label: string) => void;
  placeholder: string;
  rightAction?: ReactNode;
}

export default function SearchInput({
  label,
  value,
  displayValue,
  onChange,
  placeholder,
  rightAction,
}: Props) {
  const [query, setQuery] = useState(displayValue || value || '');
  const [suggestions, setSuggestions] = useState<GeocodeResult[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    if (displayValue !== undefined) {
      setQuery(displayValue);
    }
  }, [displayValue]);

  const handleSearch = (text: string) => {
    setQuery(text);
    setActiveIdx(-1);
    onChange(text, text);

    if (text.trim().length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      const results = await geocodeLocations(text);
      setLoading(false);
      setSuggestions(results);
      setShowSuggestions(results.length > 0);
    }, 300);
  };

  const selectSuggestion = (s: GeocodeResult) => {
    setQuery(s.display_name);
    onChange(`${s.lon},${s.lat}`, s.display_name);
    setShowSuggestions(false);
    setSuggestions([]);
    setActiveIdx(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx(i => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx(i => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Enter' && activeIdx >= 0) {
      e.preventDefault();
      selectSuggestion(suggestions[activeIdx]);
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
    }
  };

  return (
    <div className="search-input-group">
      <div className="input-label-row">
        <label className="input-label">{label}</label>
        {rightAction}
      </div>
      <div className="search-wrapper">
        <input
          type="text"
          value={query}
          onChange={e => handleSearch(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
          onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
          className="input-field search-field"
          placeholder={placeholder}
          autoComplete="off"
          required
        />
        {loading && <span className="search-spinner" aria-label="Searching" />}
        {showSuggestions && suggestions.length > 0 && (
          <ul className="suggestions-list" role="listbox">
            {suggestions.map((s, idx) => (
              <li
                key={`${s.lon}-${s.lat}-${idx}`}
                role="option"
                aria-selected={idx === activeIdx}
                onMouseDown={() => selectSuggestion(s)}
                className={`suggestion-item ${idx === activeIdx ? 'active' : ''}`}
              >
                <span className="sug-pin">📍</span>
                <span className="sug-text">{s.display_name}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

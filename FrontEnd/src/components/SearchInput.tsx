import { useState, useRef, useEffect } from 'react';

interface Props {
  label: string;
  value: string;
  onChange: (coords: string) => void;
  placeholder: string;
}

interface Suggestion {
  display_name: string;
  lat: string;
  lon: string;
}

export default function SearchInput({ label, value, onChange, placeholder }: Props) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  // When value changes (from GPS or default), update the query display
  useEffect(() => {
    if (value && !query) {
      const [lon, lat] = value.split(',');
      setQuery(`${lat}, ${lon}`);
    }
  }, [value]);

  const handleSearch = async (text: string) => {
    setQuery(text);
    if (text.length < 3) {
      setSuggestions([]);
      return;
    }

    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(text)}&limit=5&addressdetails=1`
        );
        const data = await res.json();
        setSuggestions(data);
        setShowSuggestions(true);
      } catch (err) {
        console.error('Search error:', err);
      }
    }, 500);
  };

  const selectSuggestion = (s: Suggestion) => {
    setQuery(s.display_name);
    // Backend expects "lon,lat" format
    onChange(`${s.lon},${s.lat}`);
    setShowSuggestions(false);
    setSuggestions([]);
  };

  return (
    <div className="search-input-group">
      <label className="input-label">{label}</label>
      <div className="search-wrapper">
        <input
          type="text"
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
          onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
          className="input-field search-field"
          placeholder={placeholder}
        />
        {showSuggestions && suggestions.length > 0 && (
          <ul className="suggestions-list">
            {suggestions.map((s, idx) => (
              <li
                key={idx}
                onMouseDown={() => selectSuggestion(s)}
                className="suggestion-item"
              >
                📍 {s.display_name}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
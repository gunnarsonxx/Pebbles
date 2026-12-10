import { STATE_NAMES } from '../core/taxrules';
import { PROVINCES } from '../core/canada';

/** U.S. states and Canadian provinces/territories (Quebec isn't supported yet). */
export function RegionSelect({ value, onChange, label }: { value: string; onChange: (code: string) => void; label?: string }) {
  return (
    <select className="input" value={value} aria-label={label ?? 'State or province'} onChange={(e) => onChange(e.target.value)}>
      <optgroup label="United States">
        {Object.entries(STATE_NAMES).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </optgroup>
      <optgroup label="Canada">
        {Object.entries(PROVINCES).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

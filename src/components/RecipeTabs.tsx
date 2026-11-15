import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { nextTab, RECIPE_TABS, type RecipeTab } from '../lib/recipeTab';

interface Props {
  selected: RecipeTab;
  onSelect: (tab: RecipeTab) => void;
  ariaLabel: string;
  labels: Record<RecipeTab, string>;
  panels: Record<RecipeTab, ReactNode>;
}

/**
 * Tablist with automatic activation (arrow = select). All panels stay mounted and the
 * unselected ones are hidden, so servings and typed review text survive a tab switch.
 */
export function RecipeTabs({ selected, onSelect, ariaLabel, labels, panels }: Props) {
  const refs = useRef<Partial<Record<RecipeTab, HTMLButtonElement | null>>>({});

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, tab: RecipeTab) => {
    const target = nextTab(tab, e.key);
    if (target === tab && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    refs.current[target]?.focus();
    onSelect(target);
  };

  return (
    <div className="recipe-tabs-wrap">
      <div role="tablist" aria-label={ariaLabel} className="recipe-tabs">
        {RECIPE_TABS.map((tab) => (
          <button
            key={tab}
            ref={(el) => {
              refs.current[tab] = el;
            }}
            type="button"
            role="tab"
            id={`recipe-tab-${tab}`}
            aria-controls={`recipe-panel-${tab}`}
            aria-selected={selected === tab}
            tabIndex={selected === tab ? 0 : -1}
            className="recipe-tab"
            onClick={() => onSelect(tab)}
            onKeyDown={(e) => onKeyDown(e, tab)}
          >
            {labels[tab]}
          </button>
        ))}
      </div>
      {RECIPE_TABS.map((tab) => (
        <div
          key={tab}
          role="tabpanel"
          id={`recipe-panel-${tab}`}
          aria-labelledby={`recipe-tab-${tab}`}
          tabIndex={0}
          hidden={selected !== tab}
          className="recipe-panel"
        >
          {panels[tab]}
        </div>
      ))}
    </div>
  );
}

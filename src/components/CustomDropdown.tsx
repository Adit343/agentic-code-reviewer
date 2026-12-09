'use client';

import { useState, useRef, useEffect } from 'react';
import { ChevronDown, ChevronUp, Check } from 'lucide-react';

export interface DropdownOption {
  value: string | number;
  label: string;
  badgeColor?: string;
  icon?: React.ReactNode;
}

export function CustomDropdown<T extends string | number>({
  options,
  value,
  onChange,
  placeholder = 'Select option',
  className = '',
  direction = 'down',
}: {
  options: DropdownOption[];
  value: T;
  onChange(value: NoInfer<T>): void;
  placeholder?: string;
  className?: string;
  direction?: 'up' | 'down';
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((opt) => opt.value === value);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div ref={containerRef} className={`relative inline-block text-left ${className}`}>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full items-center justify-between gap-3.5 rounded-lg border border-zinc-800 bg-zinc-950/80 px-4 py-2.5 text-xs font-medium text-zinc-200 hover:border-indigo-500/50 hover:bg-zinc-900 focus:outline-none transition-all cursor-pointer"
      >
        <div className="flex items-center gap-2 truncate">
          {selectedOption?.icon}
          <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        </div>
        {direction === 'up' ? (
          <ChevronUp className={`h-4 w-4 text-zinc-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-indigo-400' : ''}`} />
        ) : (
          <ChevronDown className={`h-4 w-4 text-zinc-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-indigo-400' : ''}`} />
        )}
      </button>

      {/* Floating Popover Menu */}
      {isOpen && (
        <div
          className={`absolute right-0 z-50 min-w-[200px] max-w-[calc(100vw-2rem)] w-full rounded-lg border border-zinc-700/80 bg-zinc-900 p-1.5 animate-in fade-in zoom-in-95 duration-150 ${
            direction === 'up' ? 'bottom-full mb-2 origin-bottom-right' : 'top-full mt-2 origin-top-right'
          }`}
        >
          <div className="max-h-60 overflow-y-auto space-y-0.5">
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => {
                    onChange(opt.value as T);
                    setIsOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-3.5 py-2.5 text-xs font-medium transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
                      : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-50'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    {opt.icon}
                    <span className={opt.badgeColor || ''}>{opt.label}</span>
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 text-indigo-400" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

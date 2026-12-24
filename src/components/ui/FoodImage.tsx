import { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { sanitizeImageUrl } from '../../lib/validation';

export const HERO_FOOD_IMAGE = '/src/assets/images/karachi_foods_hero_1798111553151.jpg';

const CATEGORY_FALLBACK_IMAGES: Array<{ keywords: string[]; src: string }> = [
  { keywords: ['bbq', 'tikka', 'kabab', 'kebab', 'grill', 'boti'], src: '/src/assets/images/dish_bbq_tikka_1798111551670.jpg' },
  { keywords: ['karahi', 'handi', 'curry', 'masala'], src: '/src/assets/images/dish_chicken_karahi_1798111553662.jpg' },
  { keywords: ['rice', 'biryani', 'pulao'], src: '/src/assets/images/dish_mutton_biryani_1798111554740.jpg' },
  { keywords: ['naan', 'roti', 'tandoor', 'bread', 'paratha'], src: '/src/assets/images/dish_garlic_naan_1798111553894.jpg' },
  { keywords: ['dessert', 'sweet', 'kheer', 'gulab', 'chai', 'drink', 'lassi', 'tea'], src: '/src/assets/images/dish_kheer_chai_1798111554280.jpg' },
];

export function resolveDishFallbackImage(name?: string, categorySlug?: string): string | null {
  const haystack = `${categorySlug || ''} ${name || ''}`.toLowerCase();
  const match = CATEGORY_FALLBACK_IMAGES.find((entry) =>
    entry.keywords.some((kw) => haystack.includes(kw))
  );
  return match ? match.src : null;
}

interface FoodImageProps {
  src?: string | null;
  alt: string;
  categoryHint?: string;
  className?: string;
}

export function FoodImage({ src, alt, categoryHint, className = '' }: FoodImageProps) {
  const [failed, setFailed] = useState(false);
  const safePrimary = sanitizeImageUrl(src);
  const fallbackAsset = resolveDishFallbackImage(alt, categoryHint);
  const effectiveSrc = !failed ? safePrimary || fallbackAsset : null;

  if (!effectiveSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F3EDE3] text-[#79523D]/70 ${className}`}
        aria-label={alt}
      >
        <UtensilsCrossed className="h-7 w-7 stroke-[1.5]" />
        <span className="mt-1.5 px-3 text-center text-xs font-medium text-[#6B584C] line-clamp-1">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}

import { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { sanitizeImageUrl } from '../../lib/validation';
import heroFeastImg from '../../assets/images/hero_karachi_feast_1798125874373.jpg';
import karahiImg from '../../assets/images/dish_chicken_karahi_1798125877137.jpg';
import tikkaImg from '../../assets/images/dish_seekh_tikka_1798125875685.jpg';
import biryaniImg from '../../assets/images/dish_biryani_copper_1798125877326.jpg';
import naanImg from '../../assets/images/dish_garlic_naan_1798125877175.jpg';
import dessertImg from '../../assets/images/dish_kulfi_dessert_1798125878725.jpg';

export const HERO_FOOD_IMAGE = heroFeastImg;

const CATEGORY_FALLBACK_IMAGES: Array<{ keywords: string[]; src: string }> = [
  { keywords: ['bbq', 'tikka', 'kabab', 'kebab', 'grill', 'boti', 'seekh', 'malai', 'platter'], src: tikkaImg },
  { keywords: ['karahi', 'handi', 'curry', 'masala', 'nihari', 'korma', 'haleem', 'meat'], src: karahiImg },
  { keywords: ['rice', 'biryani', 'pulao', 'saffron'], src: biryaniImg },
  { keywords: ['naan', 'roti', 'tandoor', 'bread', 'paratha', 'kulcha', 'raita'], src: naanImg },
  { keywords: ['dessert', 'sweet', 'kheer', 'gulab', 'kulfi', 'chai', 'drink', 'lassi', 'tea', 'beverage'], src: dessertImg },
];

export function resolveDishFallbackImage(name?: string, categorySlug?: string): string {
  const haystack = `${categorySlug || ''} ${name || ''}`.toLowerCase();
  const match = CATEGORY_FALLBACK_IMAGES.find((entry) =>
    entry.keywords.some((kw) => haystack.includes(kw))
  );
  return match ? match.src : heroFeastImg;
}

interface FoodImageProps {
  src?: string | null;
  alt: string;
  categoryHint?: string;
  className?: string;
}

export function FoodImage({ src, alt, categoryHint, className = '' }: FoodImageProps) {
  const [primaryFailed, setPrimaryFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const safePrimary = sanitizeImageUrl(src);
  const fallbackAsset = resolveDishFallbackImage(alt, categoryHint);

  const effectiveSrc = !primaryFailed && safePrimary ? safePrimary : !fallbackFailed ? fallbackAsset : null;

  if (!effectiveSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#1C1B1D] text-[#C58B68]/75 ${className}`}
        aria-label={alt}
      >
        <UtensilsCrossed className="h-7 w-7 stroke-[1.4]" />
        <span className="mt-1.5 px-3 text-center text-xs font-medium text-[#AAA4A0] line-clamp-1">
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
      onError={() => {
        if (!primaryFailed && safePrimary) {
          setPrimaryFailed(true);
        } else {
          setFallbackFailed(true);
        }
      }}
      className={`object-cover ${className}`}
    />
  );
}

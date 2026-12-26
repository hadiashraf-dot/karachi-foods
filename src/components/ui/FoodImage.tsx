import React, { useState } from 'react';
import { sanitizeImageUrl } from '../../lib/validation';
import freshHeroFeast from '../../assets/images/fresh_hero_feast_1798276859118.jpg';
import freshChickenKarahi from '../../assets/images/fresh_chicken_karahi_1798276861480.jpg';
import freshSeekhTikka from '../../assets/images/fresh_seekh_tikka_1798276859816.jpg';
import freshSaffronBiryani from '../../assets/images/fresh_saffron_biryani_1798276861832.jpg';
import freshGarlicNaan from '../../assets/images/fresh_garlic_naan_1798276862108.jpg';
import freshKulfiDessert from '../../assets/images/fresh_kulfi_dessert_1798276861263.jpg';

export const HERO_FOOD_IMAGE = freshHeroFeast;

const FALLBACK_BY_KEYWORD: Array<{ pattern: RegExp; src: string }> = [
  { pattern: /biryani|pulao|rice|mandi/i, src: freshSaffronBiryani },
  { pattern: /naan|roti|paratha|bread|kulcha|tandoor|chapati/i, src: freshGarlicNaan },
  { pattern: /tikka|kebab|kabab|bbq|grill|boti|malai|seekh|chapli|platter/i, src: freshSeekhTikka },
  { pattern: /dessert|sweet|kulfi|gulab|kheer|halwa|cake|ice|falooda|drink|lassi|chai|tea/i, src: freshKulfiDessert },
  { pattern: /karahi|handi|nihari|korma|curry|masala|haleem|daal|dal|kadhai/i, src: freshChickenKarahi },
];

export function resolveFallbackDishImage(label: string): string {
  for (const entry of FALLBACK_BY_KEYWORD) {
    if (entry.pattern.test(label)) return entry.src;
  }
  return freshChickenKarahi;
}

interface FoodImageProps {
  src?: string | null;
  alt: string;
  className?: string;
}

export function FoodImage({ src, alt, className = '' }: FoodImageProps) {
  const safeSrc = sanitizeImageUrl(src);
  const [failed, setFailed] = useState(false);

  const resolvedSrc = safeSrc && !failed ? safeSrc : resolveFallbackDishImage(alt);

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading="lazy"
      onError={() => {
        if (!failed) setFailed(true);
      }}
      className={`object-cover object-center bg-[#F3F8F1] ${className}`}
    />
  );
}

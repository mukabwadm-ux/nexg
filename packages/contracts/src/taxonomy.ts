/**
 * @nexg/contracts/taxonomy — The authoritative NexG Merchant Taxonomy.
 *
 * NexG's 21 categories and their subcategories, as the owner set them on
 * 16 Nov 2026: `./data/category-master.json`. Each subcategory reuses the
 * workflow fields of an audited profile (`PROFILE_TAXONOMY` below, the 21
 * original verticals and 140 subcategories), named by its `base`.
 *
 * Retired categories and subcategories still resolve through the lookups
 * (getCategoryById redirects a retired category to the one that replaced it),
 * but are never listed.
 */
import { z } from 'zod';

import master from './data/category-master.json';

export const MerchantSubcategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.string(),
  categoryId: z.string(),
  fulfillmentHint: z.string(),
  workflowHint: z.string(),
  fields: z.array(z.string()),
  /** The heading this subcategory sits under in pickers (Wellness). */
  group: z.string().optional(),
  suggestedItemCount: z.number().int().default(30),
  defaultWorkflow: z.string(),
  catalogueExample: z
    .object({
      name: z.string(),
      description: z.string(),
      pricePlaceholder: z.string(),
      photoHint: z.string(),
    })
    .optional(),
  workflow: z
    .object({
      status: z.enum(['designed', 'live']),
      groups: z.array(
        z.object({
          title: z.string(),
          steps: z.array(z.string()),
        }),
      ),
      policyNote: z.string().optional(),
    })
    .optional(),
});
export type MerchantSubcategory = z.infer<typeof MerchantSubcategorySchema>;

export const MerchantCategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.string(),
  color: z.string(),
  bg: z.string(),
  desc: z.string(),
  image: z.string().optional(),
  cardKind: z.enum(['menu', 'services', 'products']),
  etaStyle: z.enum(['minutes', 'turnaround']),
  prepTimeRequired: z.boolean().optional(),
  sort: z.number().int(),
  subcategories: z.array(MerchantSubcategorySchema),
});
export type MerchantCategory = z.infer<typeof MerchantCategorySchema>;

export interface CatalogueExample {
  name: string;
  description: string;
  pricePlaceholder: string;
  photoHint: string;
}

const CATEGORY_CATALOGUE_EXAMPLES: Record<string, CatalogueExample> = {
  games_sports: {
    name: '5-a-side pitch · 1 hour',
    description: 'Add the activity, session length, group size, and what is included.',
    pricePlaceholder: 'e.g. 3,000',
    photoHint: 'Show the venue, equipment, or game guests will use.',
  },
  movers_relocation: {
    name: 'One-bedroom move · within Nairobi',
    description: 'Add the move size, crew and vehicle, packing, and what the price covers.',
    pricePlaceholder: 'e.g. 15,000',
    photoHint: 'Show your truck, crew, or a packed load.',
  },
  premium_services: {
    name: 'VIP table booking · up to 6 guests',
    description: 'Add the venue or service, guest numbers, and what the package includes.',
    pricePlaceholder: 'e.g. 25,000',
    photoHint: 'Show the venue, vehicle, or experience guests can expect.',
  },
  pets: {
    name: 'Adult dry dog food · 15 kg',
    description: 'Add the brand, the pet and its age, the pack size, and what is inside.',
    pricePlaceholder: 'e.g. 6,500',
    photoHint: 'Show the pack, the product, or the service at your shop.',
  },
  adults_only: {
    name: 'Discreet wellness product',
    description: 'Add the product type, size, and useful details for the guest.',
    pricePlaceholder: 'e.g. 2,500',
    photoHint: 'Show the product and its packaging clearly.',
  },
  airport_transfers: {
    name: 'Airport pickup · sedan',
    description: 'Add the route, passenger capacity, and what the fare includes.',
    pricePlaceholder: 'e.g. 3,500',
    photoHint: 'Show the vehicle guests will ride in.',
  },
  alcohol_beverages: {
    name: 'Red wine · 750 ml',
    description: 'Add the beverage type, size, and brand or origin.',
    pricePlaceholder: 'e.g. 1,800',
    photoHint: 'Show the bottle and its label.',
  },
  fashion_apparel: {
    name: 'Linen shirt · size M',
    description: 'Add the material, size or fit, and available colours.',
    pricePlaceholder: 'e.g. 2,200',
    photoHint: 'Show the item clearly, including its fit or details.',
  },
  beauty: {
    name: 'Shea face cream · 50 ml',
    description: 'Add the product size, key ingredients, and intended use.',
    pricePlaceholder: 'e.g. 1,400',
    photoHint: 'Show the product and its label.',
  },
  vehicle_rentals: {
    name: 'Compact sedan · per day',
    description: 'Add the vehicle model, rental period, and included terms.',
    pricePlaceholder: 'e.g. 6,500',
    photoHint: 'Show the available vehicle.',
  },
  experiences: {
    name: 'Sunset dhow cruise · 2 guests',
    description: 'Add the duration, group size, and what is included.',
    pricePlaceholder: 'e.g. 4,500',
    photoHint: 'Show the activity or destination guests can expect.',
  },
  financial_services: {
    name: 'Tax filing consultation',
    description: 'Add the service scope, duration, and what the fee covers.',
    pricePlaceholder: 'e.g. 2,000',
    photoHint: 'Show your team, workspace, or service in action.',
  },
  flowers_gifts: {
    name: 'Seasonal bouquet · 12 stems',
    description: 'Add the flower types, size, and wrapping included.',
    pricePlaceholder: 'e.g. 3,000',
    photoHint: 'Show the finished arrangement.',
  },
  restaurants_food: {
    name: 'Nyama choma · half kilo',
    description: 'Goat, served with kachumbari and ugali.',
    pricePlaceholder: 'e.g. 850',
    photoHint: 'Show the prepared dish as it is served.',
  },
  groceries_essentials: {
    name: 'Maize flour · 2 kg',
    description: 'Add the brand, pack size, and any useful product details.',
    pricePlaceholder: 'e.g. 180',
    photoHint: 'Show the product packaging and size.',
  },
  laundry_cleaning: {
    name: 'Wash and fold · 5 kg',
    description: 'Add the service quantity, turnaround, and included care.',
    pricePlaceholder: 'e.g. 700',
    photoHint: 'Show your service or the finished result.',
  },
  marketplace: {
    name: 'Handwoven market basket',
    description: 'Add the material, dimensions, and how it is made.',
    pricePlaceholder: 'e.g. 1,600',
    photoHint: 'Show the item from a clear angle.',
  },
  pharmacy: {
    name: 'Digital thermometer',
    description: 'Add the product model, pack contents, and key details.',
    pricePlaceholder: 'e.g. 950',
    photoHint: 'Show the product and its packaging.',
  },
  health: {
    name: 'Nutrition consultation',
    description: 'Add the appointment length, focus, and delivery format.',
    pricePlaceholder: 'e.g. 2,500',
    photoHint: 'Show your practice or service setting.',
  },
  tech_electronics: {
    name: 'Wireless headphones',
    description: 'Add the model, compatibility, and what is in the box.',
    pricePlaceholder: 'e.g. 4,900',
    photoHint: 'Show the product and included accessories.',
  },
  travel_tours: {
    name: 'Nairobi day tour · 1 guest',
    description: 'Add the duration, itinerary highlights, and inclusions.',
    pricePlaceholder: 'e.g. 5,500',
    photoHint: 'Show the destination or tour experience.',
  },
  vehicle_services: {
    name: 'Exterior car wash',
    description: 'Add the vehicle type, service steps, and estimated duration.',
    pricePlaceholder: 'e.g. 800',
    photoHint: 'Show your service or a finished vehicle.',
  },
  wellness: {
    name: 'Yoga session · 60 minutes',
    description: 'Add the session style, duration, and what guests need.',
    pricePlaceholder: 'e.g. 1,500',
    photoHint: 'Show the class or wellness space.',
  },
  concierge_services: {
    name: 'Same-day personal errand',
    description: 'Add the service area, what is included, and any limits.',
    pricePlaceholder: 'e.g. 1,200',
    photoHint: 'Show your team or service in action.',
  },
  logistics_shipping: {
    name: 'Nairobi parcel delivery · small',
    description: 'Add the parcel size, service area, and delivery option.',
    pricePlaceholder: 'e.g. 500',
    photoHint: 'Show the parcel size or delivery service.',
  },
};

const SUBCATEGORY_CATALOGUE_EXAMPLES: Record<string, CatalogueExample> = {
  adult_products: {
    name: 'Discreet personal wellness item',
    description: 'Include the product type, material, and size.',
    pricePlaceholder: 'e.g. 2,500',
    photoHint: 'Show the product with neutral, discreet packaging.',
  },
  adult_wellness: {
    name: 'Adult wellness kit',
    description: 'Describe the contents and any product-use details.',
    pricePlaceholder: 'e.g. 1,800',
    photoHint: 'Show the kit contents and packaging.',
  },
  cigarettes: {
    name: 'Cigarettes · 20-pack',
    description: 'Include the exact pack size and required label details.',
    pricePlaceholder: 'e.g. 350',
    photoHint: 'Show the pack and its label clearly.',
  },
  cigars: {
    name: 'Single cigar',
    description: 'Include the cigar type and individual or pack quantity.',
    pricePlaceholder: 'e.g. 900',
    photoHint: 'Show the cigar and its packaging.',
  },
  vapes: {
    name: 'Reusable vape device',
    description: 'Include the device type and product-specific details.',
    pricePlaceholder: 'e.g. 2,800',
    photoHint: 'Show the device and packaging without promotional claims.',
  },
  adult_accessories: {
    name: 'Adult accessory',
    description: 'Name the actual item and include size or material details.',
    pricePlaceholder: 'e.g. 1,200',
    photoHint: 'Show the item clearly with discreet presentation.',
  },
};

export function getCatalogueExample(
  categoryId: string | null | undefined,
  subcategoryId?: string | null,
): CatalogueExample | undefined {
  if (!categoryId) return undefined;
  const category = getCategoryById(categoryId);
  if (!category) return undefined;
  const specialtyExample = subcategoryId
    ? (SUBCATEGORY_CATALOGUE_EXAMPLES[subcategoryId] ??
      category.subcategories.find((subcategory) => subcategory.id === subcategoryId)
        ?.catalogueExample)
    : undefined;
  return specialtyExample ?? CATEGORY_CATALOGUE_EXAMPLES[category.id];
}

/**
 * The audited verticals and subcategories every current subcategory takes its
 * workflow fields from. Not listed anywhere; see MERCHANT_TAXONOMY.
 */
const PROFILE_TAXONOMY: readonly MerchantCategory[] = [
  {
    id: 'adults_only',
    name: 'Adults Only',
    icon: 'ShieldAlert',
    color: '#7c3aed',
    bg: '#f5f3ff',
    desc: 'Age-restricted products and adult wellness',
    cardKind: 'products',
    etaStyle: 'minutes',
    sort: 1,
    subcategories: [
      {
        id: 'adult_products',
        name: 'Adult Products',
        icon: 'PackageOpen',
        categoryId: 'adults_only',
        fulfillmentHint: 'discreet_packaging',
        workflowHint: 'age_verification_mandatory',
        fields: ['packaging_style', 'age_gate_method', 'signature_required', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Business review → product setup → discreet delivery preferences → guest eligibility check → payment → delivery or pickup → handover outcome',
        workflow: {
          status: 'designed',
          groups: [
            {
              title: 'Merchant setup',
              steps: [
                'Complete business and document review',
                'Enter product names, details, and prices',
                'Set discreet packaging and handover preferences',
                'Choose availability and delivery or pickup areas',
              ],
            },
            {
              title: 'Guest journey',
              steps: [
                'Browse adult products',
                'Review product details and eligibility notice',
                'Choose item and quantity',
                'Enter delivery or pickup details',
                'Complete eligibility checks at the point required by the verified policy',
              ],
            },
            {
              title: 'Order handling',
              steps: [
                'Merchant confirms item availability',
                'Prepare the order using the selected packaging preference',
                'Coordinate delivery or pickup',
                'Record successful handover or route an exception to support',
              ],
            },
          ],
          policyNote:
            'Eligibility, age-check, and handover rules need policy verification. Product options, stock tracking, and the eligibility flow are not yet implemented.',
        },
      },
      {
        id: 'adult_wellness',
        name: 'Adult Wellness',
        icon: 'HeartPulse',
        categoryId: 'adults_only',
        fulfillmentHint: 'discreet_packaging',
        workflowHint: 'age_verification_mandatory',
        fields: ['packaging_style', 'age_gate_method', 'booking_required', 'home_service'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Choose retail or appointment services → configure products or availability → guest selects product or service → confirmation → fulfilment or appointment',
        workflow: {
          status: 'designed',
          groups: [
            {
              title: 'Merchant setup',
              steps: [
                'Choose whether you offer retail products, appointments, or both',
                'Describe each product or wellness service',
                'Set whether appointments or home service are available',
                'Complete business and document review',
              ],
            },
            {
              title: 'Guest journey',
              steps: [
                'Choose a product or wellness service',
                'For a service, request an available time and service location',
                'Review service details and eligibility notice',
                'Complete any eligibility steps required by the verified policy',
                'Review the quote and payment method',
              ],
            },
            {
              title: 'Order handling',
              steps: [
                'Merchant confirms product availability or appointment request',
                'Agree any service details before confirmation',
                'Fulfil the order or appointment',
                'Record completion or route a change request to support',
              ],
            },
          ],
          policyNote:
            'Eligibility requirements and service-specific policies need verification. Appointment scheduling and home-service booking are not yet implemented.',
        },
      },
      {
        id: 'cigarettes',
        name: 'Cigarettes',
        icon: 'Flame',
        categoryId: 'adults_only',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'age_verification_mandatory',
        fields: ['license_number', 'age_gate_method', 'brands_stocked_text', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Licence review → cigarette brand and pack setup → guest eligibility check → payment → delivery or pickup → recipient check',
        workflow: {
          status: 'designed',
          groups: [
            {
              title: 'Merchant setup',
              steps: [
                'Provide business and licence details for verification',
                'List the cigarette brands and pack details you stock',
                'Set availability and minimum order details',
                'Complete document review before listing',
              ],
            },
            {
              title: 'Guest journey',
              steps: [
                'Browse available cigarette products',
                'Review pack details and eligibility notice',
                'Choose an available item and quantity',
                'Complete eligibility checks at the point required by the verified policy',
              ],
            },
            {
              title: 'Order handling',
              steps: [
                'Merchant confirms stock',
                'Prepare the order for delivery or pickup',
                'Complete the approved recipient check at handover',
                'Record handover or route a failed check to support',
              ],
            },
          ],
          policyNote:
            'Licence requirements, age-check rules, purchase limits, and handover procedures need verification. Restricted-item eligibility is not yet implemented.',
        },
      },
      {
        id: 'cigars',
        name: 'Cigars',
        icon: 'Flame',
        categoryId: 'adults_only',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'age_verification_mandatory',
        fields: ['license_number', 'age_gate_method', 'brands_stocked_text', 'gift_packaging'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Licence review → cigar brand and format setup → gift-packaging choice → guest eligibility check → payment → handover',
        workflow: {
          status: 'designed',
          groups: [
            {
              title: 'Merchant setup',
              steps: [
                'Provide business and licence details for verification',
                'List cigar brands and the formats you offer',
                'Set gift-packaging options and availability',
                'Complete document review before listing',
              ],
            },
            {
              title: 'Guest journey',
              steps: [
                'Browse cigar brands and formats',
                'Choose an item and any gift-packaging option',
                'Review the eligibility notice and delivery or pickup details',
                'Complete eligibility checks at the point required by the verified policy',
              ],
            },
            {
              title: 'Order handling',
              steps: [
                'Merchant confirms stock and gift details',
                'Prepare the order using the selected packaging',
                'Complete the approved recipient check at handover',
                'Record handover or route an exception to support',
              ],
            },
          ],
          policyNote:
            'Licence requirements, age-check rules, purchase limits, and handover procedures need verification. Restricted-item eligibility is not yet implemented.',
        },
      },
      {
        id: 'vapes',
        name: 'Vapes',
        icon: 'Wind',
        categoryId: 'adults_only',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'age_verification_mandatory',
        fields: ['vape_device_types', 'age_gate_method', 'license_number', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Licence review → device-type setup → guest eligibility check → payment → delivery or pickup → recipient check',
        workflow: {
          status: 'designed',
          groups: [
            {
              title: 'Merchant setup',
              steps: [
                'Provide business and licence details for verification',
                'Describe the vape device types you offer',
                'Set availability and minimum order details',
                'Complete document review before listing',
              ],
            },
            {
              title: 'Guest journey',
              steps: [
                'Browse available device types and product details',
                'Choose an available item and quantity',
                'Review the eligibility notice and delivery or pickup details',
                'Complete eligibility checks at the point required by the verified policy',
              ],
            },
            {
              title: 'Order handling',
              steps: [
                'Merchant confirms availability',
                'Prepare the order for delivery or pickup',
                'Complete the approved recipient check at handover',
                'Record handover or route an exception to support',
              ],
            },
          ],
          policyNote:
            'Licence requirements, age-check rules, product restrictions, and handover procedures need verification. Restricted-item eligibility is not yet implemented.',
        },
      },
      {
        id: 'adult_accessories',
        name: 'Adult Accessories',
        icon: 'Star',
        categoryId: 'adults_only',
        fulfillmentHint: 'discreet_packaging',
        workflowHint: 'age_verification_mandatory',
        fields: ['packaging_style', 'age_gate_method', 'signature_required'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Accessory details and packaging preferences → guest eligibility check → payment → delivery or pickup → configured handover',
        workflow: {
          status: 'designed',
          groups: [
            {
              title: 'Merchant setup',
              steps: [
                'Describe accessories and relevant product details',
                'Set discreet packaging and signature preferences',
                'Choose availability and delivery or pickup areas',
                'Complete business and document review',
              ],
            },
            {
              title: 'Guest journey',
              steps: [
                'Browse adult accessories',
                'Review item details and eligibility notice',
                'Choose an item and quantity',
                'Enter delivery or pickup details',
                'Complete eligibility checks at the point required by the verified policy',
              ],
            },
            {
              title: 'Order handling',
              steps: [
                'Merchant confirms item availability',
                'Prepare the order using the selected packaging preference',
                'Apply the configured signature preference where supported',
                'Record handover or route an exception to support',
              ],
            },
          ],
          policyNote:
            'Eligibility, age-check, and handover rules need policy verification. Product options, stock tracking, and the eligibility flow are not yet implemented.',
        },
      },
    ],
  },
  {
    id: 'airport_transfers',
    name: 'Airport Transfers',
    icon: 'Plane',
    color: '#0284c7',
    bg: '#f0f9ff',
    desc: 'Professional airport pickup, drop-off and executive transfers',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 2,
    subcategories: [
      {
        id: 'airport_pickup',
        name: 'Airport Pickup',
        icon: 'ArrowDown',
        categoryId: 'airport_transfers',
        fulfillmentHint: 'scheduled_transfer',
        workflowHint: 'booking_dispatch',
        fields: [
          'vehicle_types_transfer',
          'fleet_size',
          'available_24hr',
          'advance_booking_hrs',
          'flight_tracking',
          'chauffeur_uniform',
          'corporate_billing',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'airport_dropoff',
        name: 'Airport Drop-off',
        icon: 'ArrowUp',
        categoryId: 'airport_transfers',
        fulfillmentHint: 'scheduled_transfer',
        workflowHint: 'booking_dispatch',
        fields: [
          'vehicle_types_transfer',
          'fleet_size',
          'available_24hr',
          'advance_booking_hrs',
          'chauffeur_uniform',
          'corporate_billing',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'meet_greet',
        name: 'Meet & Greet',
        icon: 'Handshake',
        categoryId: 'airport_transfers',
        fulfillmentHint: 'scheduled_transfer',
        workflowHint: 'booking_dispatch',
        fields: [
          'vehicle_types_transfer',
          'fleet_size',
          'meet_greet_signage',
          'waiting_time_min',
          'chauffeur_uniform',
          'corporate_billing',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'executive_transfer',
        name: 'Executive Transfer',
        icon: 'Car',
        categoryId: 'airport_transfers',
        fulfillmentHint: 'executive_transfer',
        workflowHint: 'booking_dispatch_priority',
        fields: [
          'vehicle_types_transfer',
          'fleet_size',
          'available_24hr',
          'advance_booking_hrs',
          'corporate_billing',
          'chauffeur_uniform',
          'flight_tracking',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
    ],
  },
  {
    id: 'alcohol_beverages',
    name: 'Alcohol & Beverages',
    icon: 'GlassWater',
    color: '#7e22ce',
    bg: '#faf5ff',
    desc: 'Licensed spirits, wines, beers and cocktail mixers',
    cardKind: 'menu',
    etaStyle: 'minutes',
    sort: 3,
    subcategories: [
      {
        id: 'wine',
        name: 'Wine',
        icon: 'GlassWater',
        categoryId: 'alcohol_beverages',
        fulfillmentHint: 'age_verified_last_mile',
        workflowHint: 'age_gate_required',
        fields: [
          'liquor_license',
          'wine_origins',
          'cold_delivery',
          'gift_wrapping',
          'min_order',
          'age_gate_method',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'spirits',
        name: 'Spirits',
        icon: 'GlassWater',
        categoryId: 'alcohol_beverages',
        fulfillmentHint: 'age_verified_last_mile',
        workflowHint: 'age_gate_required',
        fields: [
          'liquor_license',
          'brands_stocked_text',
          'gift_wrapping',
          'min_order',
          'age_gate_method',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'beer',
        name: 'Beer',
        icon: 'Beer',
        categoryId: 'alcohol_beverages',
        fulfillmentHint: 'age_verified_last_mile',
        workflowHint: 'age_gate_required',
        fields: [
          'liquor_license',
          'cold_delivery',
          'returnable_bottles',
          'brands_stocked_text',
          'min_order',
          'age_gate_method',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'champagne',
        name: 'Champagne',
        icon: 'GlassWater',
        categoryId: 'alcohol_beverages',
        fulfillmentHint: 'age_verified_last_mile',
        workflowHint: 'age_gate_required',
        fields: [
          'liquor_license',
          'occasions_spec',
          'cold_delivery',
          'gift_wrapping',
          'age_gate_method',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'cocktail_mixers',
        name: 'Cocktail Mixers',
        icon: 'GlassWater',
        categoryId: 'alcohol_beverages',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'age_gate_required',
        fields: ['liquor_license', 'gift_packaging', 'min_order', 'age_gate_method'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'liquor_stores',
        name: 'Liquor Stores',
        icon: 'Store',
        categoryId: 'alcohol_beverages',
        fulfillmentHint: 'age_verified_last_mile',
        workflowHint: 'age_gate_required',
        fields: [
          'liquor_license',
          'cold_delivery',
          'min_order',
          'corporate_billing',
          'age_gate_method',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
    ],
  },
  {
    id: 'fashion_apparel',
    name: 'Fashion & Apparel',
    icon: 'Shirt',
    color: '#db2777',
    bg: '#fdf2f8',
    desc: 'Clothing, shoes, bags, watches and fashion accessories',
    cardKind: 'products',
    etaStyle: 'minutes',
    sort: 4,
    subcategories: [
      {
        id: 'mens_fashion',
        name: "Men's Fashion",
        icon: 'User',
        categoryId: 'fashion_apparel',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'brand_tier',
          'size_range_adults',
          'has_physical_store',
          'custom_tailoring',
          'style_consultation',
          'return_policy',
          'packaging_fashion',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'womens_fashion',
        name: "Women's Fashion",
        icon: 'User',
        categoryId: 'fashion_apparel',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'brand_tier',
          'size_range_adults',
          'has_physical_store',
          'custom_tailoring',
          'style_consultation',
          'return_policy',
          'packaging_fashion',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'kids_fashion',
        name: 'Kids Fashion',
        icon: 'Baby',
        categoryId: 'fashion_apparel',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'brand_tier',
          'kids_age_range',
          'school_uniforms',
          'return_policy',
          'packaging_fashion',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'shoes',
        name: 'Shoes',
        icon: 'Footprints',
        categoryId: 'fashion_apparel',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'brand_tier',
          'shoe_size_system',
          'has_physical_store',
          'return_policy',
          'packaging_fashion',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'bags',
        name: 'Bags',
        icon: 'ShoppingBag',
        categoryId: 'fashion_apparel',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'brand_tier',
          'authenticity_guarantee',
          'warranty_offered',
          'return_policy',
          'packaging_fashion',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'watches',
        name: 'Watches',
        icon: 'Watch',
        categoryId: 'fashion_apparel',
        fulfillmentHint: 'secure_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'brand_tier',
          'authenticity_guarantee',
          'warranty_offered',
          'return_policy',
          'packaging_fashion',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'accessories',
        name: 'Accessories',
        icon: 'Sparkles',
        categoryId: 'fashion_apparel',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['brand_tier', 'has_physical_store', 'return_policy', 'packaging_fashion'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
    ],
  },
  {
    id: 'beauty',
    name: 'Beauty',
    icon: 'Sparkles',
    color: '#be185d',
    bg: '#fdf2f8',
    desc: 'Makeup, skincare, haircare, fragrances and cosmetics',
    cardKind: 'products',
    etaStyle: 'minutes',
    sort: 5,
    subcategories: [
      {
        id: 'makeup',
        name: 'Makeup',
        icon: 'Sparkles',
        categoryId: 'beauty',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'booking_or_dispatch',
        fields: [
          'booking_required',
          'professional_artists',
          'bridal_packages',
          'event_makeup',
          'home_service',
          'products_for_sale',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'skincare',
        name: 'Skincare',
        icon: 'Droplet',
        categoryId: 'beauty',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'skin_types_served',
          'dermatologist_backed',
          'custom_routine_consult',
          'home_service',
          'products_for_sale',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'haircare',
        name: 'Haircare',
        icon: 'Scissors',
        categoryId: 'beauty',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'booking_or_dispatch',
        fields: ['hair_types_served', 'home_visits', 'booking_required', 'products_for_sale'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'fragrances',
        name: 'Fragrances',
        icon: 'Wind',
        categoryId: 'beauty',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['fragrance_families', 'gift_wrapping', 'products_for_sale'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'cosmetics_stores',
        name: 'Cosmetics Stores',
        icon: 'Store',
        categoryId: 'beauty',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['own_brand', 'multi_brand', 'has_physical_store', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
    ],
  },
  {
    id: 'vehicle_rentals',
    name: 'Vehicle Rentals',
    icon: 'Car',
    color: '#0369a1',
    bg: '#f0f9ff',
    desc: 'Short and long-term vehicle hire including cars and bikes',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 6,
    subcategories: [
      {
        id: 'car_rental',
        name: 'Car Rental',
        icon: 'Car',
        categoryId: 'vehicle_rentals',
        fulfillmentHint: 'vehicle_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'vehicle_types_rental',
          'fleet_size',
          'min_rental_duration',
          'with_driver',
          'insurance_included',
          'fuel_policy',
          'deposit_policy_text',
          'corporate_billing',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'self_drive',
        name: 'Self Drive',
        icon: 'Shield',
        categoryId: 'vehicle_rentals',
        fulfillmentHint: 'vehicle_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'vehicle_types_rental',
          'fleet_size',
          'min_rental_duration',
          'insurance_included',
          'fuel_policy',
          'deposit_policy_text',
          'age_requirement',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'corporate_rental',
        name: 'Corporate Rental',
        icon: 'Building',
        categoryId: 'vehicle_rentals',
        fulfillmentHint: 'vehicle_dispatch',
        workflowHint: 'booking_dispatch_priority',
        fields: [
          'vehicle_types_rental',
          'fleet_size',
          'billing_cycle',
          'dedicated_account_mgr',
          'insurance_included',
          'fuel_policy',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'long_term_rental',
        name: 'Long-Term Rental',
        icon: 'Calendar',
        categoryId: 'vehicle_rentals',
        fulfillmentHint: 'vehicle_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'vehicle_types_rental',
          'fleet_size',
          'min_rental_duration',
          'insurance_included',
          'fuel_policy',
          'deposit_policy_text',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'bike_rental',
        name: 'Bike Rental',
        icon: 'Bike',
        categoryId: 'vehicle_rentals',
        fulfillmentHint: 'vehicle_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'bike_types',
          'fleet_size',
          'min_rental_duration',
          'insurance_included',
          'deposit_policy_text',
          'with_driver',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
    ],
  },
  {
    id: 'experiences',
    name: 'Experiences',
    icon: 'Ticket',
    color: '#ea580c',
    bg: '#fff7ed',
    desc: 'Events, workshops, photography, sports and recreational activities',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 7,
    subcategories: [
      {
        id: 'concerts',
        name: 'Concerts',
        icon: 'Music',
        categoryId: 'experiences',
        fulfillmentHint: 'ticket_delivery',
        workflowHint: 'event_dispatch',
        fields: ['avg_attendees', 'ticket_delivery_method', 'vip_packages', 'advance_booking_hrs'],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'festivals',
        name: 'Festivals',
        icon: 'Sparkles',
        categoryId: 'experiences',
        fulfillmentHint: 'ticket_delivery',
        workflowHint: 'event_dispatch',
        fields: ['avg_attendees', 'ticket_delivery_method', 'vip_packages', 'advance_booking_hrs'],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'conferences',
        name: 'Conferences',
        icon: 'Mic',
        categoryId: 'experiences',
        fulfillmentHint: 'ticket_delivery',
        workflowHint: 'booking_dispatch',
        fields: ['capacity_range', 'av_equipment', 'catering_available', 'advance_booking_hrs'],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'private_events',
        name: 'Private Events',
        icon: 'GlassWater',
        categoryId: 'experiences',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'event_planning_offered',
          'venue_sourcing',
          'min_headcount',
          'max_headcount',
          'advance_booking_hrs',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'photography',
        name: 'Photography',
        icon: 'Camera',
        categoryId: 'experiences',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'booking_required',
          'session_duration_text',
          'max_group_size',
          'equipment_provided',
          'home_service',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'workshops',
        name: 'Workshops',
        icon: 'Presentation',
        categoryId: 'experiences',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'booking_required',
          'session_duration_text',
          'max_group_size',
          'equipment_provided',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'classes',
        name: 'Classes',
        icon: 'BookOpen',
        categoryId: 'experiences',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'booking_required',
          'session_duration_text',
          'max_group_size',
          'recurring_sessions',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'sports_activities',
        name: 'Sports Activities',
        icon: 'Activity',
        categoryId: 'experiences',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'booking_dispatch',
        fields: ['booking_required', 'max_group_size', 'equipment_provided', 'recurring_sessions'],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'recreation',
        name: 'Recreation',
        icon: 'Trees',
        categoryId: 'experiences',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'booking_dispatch',
        fields: ['booking_required', 'max_group_size', 'equipment_provided', 'advance_booking_hrs'],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
    ],
  },
  {
    id: 'financial_services',
    name: 'Financial Services',
    icon: 'Briefcase',
    color: '#059669',
    bg: '#f0fdf4',
    desc: 'Banking, forex, insurance, payments and Sacco services',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 8,
    subcategories: [
      {
        id: 'banking',
        name: 'Banking',
        icon: 'DollarSign',
        categoryId: 'financial_services',
        fulfillmentHint: 'digital_or_in_branch',
        workflowHint: 'appointment_or_digital',
        fields: [
          'regulatory_license',
          'fin_services_offered_bank',
          'physical_locations_count',
          'digital_platform',
          'operating_hours_text',
        ],
        suggestedItemCount: 12,
        defaultWorkflow:
          'Service selection → eligibility/compliance → customer details → quote/fee disclosure → digital or branch appointment → confirmation',
      },
      {
        id: 'forex',
        name: 'Forex',
        icon: 'Coins',
        categoryId: 'financial_services',
        fulfillmentHint: 'in_branch',
        workflowHint: 'appointment_or_digital',
        fields: [
          'regulatory_license',
          'currencies_traded',
          'physical_locations_count',
          'digital_platform',
          'operating_hours_text',
        ],
        suggestedItemCount: 12,
        defaultWorkflow:
          'Service selection → eligibility/compliance → customer details → quote/fee disclosure → digital or branch appointment → confirmation',
      },
      {
        id: 'insurance',
        name: 'Insurance',
        icon: 'ShieldCheck',
        categoryId: 'financial_services',
        fulfillmentHint: 'digital_or_in_branch',
        workflowHint: 'appointment_or_digital',
        fields: [
          'regulatory_license',
          'insurance_types',
          'physical_locations_count',
          'digital_platform',
        ],
        suggestedItemCount: 12,
        defaultWorkflow:
          'Service selection → eligibility/compliance → customer details → quote/fee disclosure → digital or branch appointment → confirmation',
      },
      {
        id: 'payments',
        name: 'Payments',
        icon: 'CreditCard',
        categoryId: 'financial_services',
        fulfillmentHint: 'digital',
        workflowHint: 'digital_dispatch',
        fields: [
          'regulatory_license',
          'payment_channels',
          'digital_platform',
          'physical_locations_count',
        ],
        suggestedItemCount: 12,
        defaultWorkflow:
          'Service selection → eligibility/compliance → customer details → quote/fee disclosure → digital or branch appointment → confirmation',
      },
      {
        id: 'remittance',
        name: 'Remittance',
        icon: 'Send',
        categoryId: 'financial_services',
        fulfillmentHint: 'digital_or_in_branch',
        workflowHint: 'digital_dispatch',
        fields: [
          'regulatory_license',
          'remittance_corridors',
          'digital_platform',
          'physical_locations_count',
        ],
        suggestedItemCount: 12,
        defaultWorkflow:
          'Service selection → eligibility/compliance → customer details → quote/fee disclosure → digital or branch appointment → confirmation',
      },
      {
        id: 'sacco_services',
        name: 'Sacco Services',
        icon: 'Users',
        categoryId: 'financial_services',
        fulfillmentHint: 'in_branch',
        workflowHint: 'appointment',
        fields: [
          'regulatory_license',
          'sacco_services_offered',
          'physical_locations_count',
          'operating_hours_text',
        ],
        suggestedItemCount: 12,
        defaultWorkflow:
          'Service selection → eligibility/compliance → customer details → quote/fee disclosure → digital or branch appointment → confirmation',
      },
      {
        id: 'business_services',
        name: 'Business Services',
        icon: 'Briefcase',
        categoryId: 'financial_services',
        fulfillmentHint: 'digital_or_in_branch',
        workflowHint: 'appointment_or_digital',
        fields: [
          'regulatory_license',
          'biz_services_offered',
          'physical_locations_count',
          'digital_platform',
        ],
        suggestedItemCount: 12,
        defaultWorkflow:
          'Service selection → eligibility/compliance → customer details → quote/fee disclosure → digital or branch appointment → confirmation',
      },
    ],
  },
  {
    id: 'flowers_gifts',
    name: 'Flowers & Gifts',
    icon: 'Gift',
    color: '#e11d48',
    bg: '#fff1f2',
    desc: 'Flowers, gift hampers, cakes, chocolates and occasion gifts',
    cardKind: 'products',
    etaStyle: 'minutes',
    sort: 9,
    subcategories: [
      {
        id: 'flowers',
        name: 'Flowers',
        icon: 'Flower',
        categoryId: 'flowers_gifts',
        fulfillmentHint: 'same_day_last_mile',
        workflowHint: 'order_dispatch_express',
        fields: [
          'fresh_or_preserved',
          'subscription_bouquets',
          'same_day_delivery',
          'custom_messages',
          'advance_order_hrs',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'gift_hampers',
        name: 'Gift Hampers',
        icon: 'Gift',
        categoryId: 'flowers_gifts',
        fulfillmentHint: 'same_day_last_mile',
        workflowHint: 'order_dispatch_express',
        fields: [
          'custom_curation',
          'corporate_gifting',
          'hamper_price_ranges',
          'same_day_delivery',
          'custom_messages',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'cakes',
        name: 'Cakes',
        icon: 'Cake',
        categoryId: 'flowers_gifts',
        fulfillmentHint: 'scheduled_last_mile',
        workflowHint: 'order_dispatch_scheduled',
        fields: [
          'custom_cake_design',
          'dietary_options_cake',
          'min_advance_order_hrs',
          'same_day_delivery',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'chocolates',
        name: 'Chocolates',
        icon: 'Cookie',
        categoryId: 'flowers_gifts',
        fulfillmentHint: 'same_day_last_mile',
        workflowHint: 'order_dispatch_express',
        fields: ['gift_wrapping', 'custom_messages', 'same_day_delivery', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'personalized_gifts',
        name: 'Personalized Gifts',
        icon: 'Sparkles',
        categoryId: 'flowers_gifts',
        fulfillmentHint: 'scheduled_last_mile',
        workflowHint: 'order_dispatch_scheduled',
        fields: ['custom_messages', 'advance_order_hrs', 'corporate_gifting'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'occasion_gifts',
        name: 'Occasion Gifts',
        icon: 'Heart',
        categoryId: 'flowers_gifts',
        fulfillmentHint: 'same_day_last_mile',
        workflowHint: 'order_dispatch_express',
        fields: ['occasions_spec', 'same_day_delivery', 'custom_messages', 'gift_wrapping'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
    ],
  },
  {
    id: 'restaurants_food',
    name: 'Restaurants & Food',
    icon: 'Utensils',
    color: '#d97706',
    bg: '#fffbeb',
    desc: 'Restaurants, fast food, cafés, cloud kitchens and catering',
    cardKind: 'menu',
    etaStyle: 'minutes',
    prepTimeRequired: true,
    sort: 10,
    subcategories: [
      {
        id: 'restaurant',
        name: 'Restaurant',
        icon: 'Utensils',
        categoryId: 'restaurants_food',
        fulfillmentHint: 'last_mile_food_hot',
        workflowHint: 'order_dispatch_immediate',
        fields: [
          'cuisine_types',
          'table_service',
          'avg_prep_time',
          'has_physical_seating',
          'reservation_system',
          'min_order',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → required options → optional add-ons → cart → delivery/pickup or dine-in option → payment → live order',
      },
      {
        id: 'fast_food',
        name: 'Fast Food',
        icon: 'Beef',
        categoryId: 'restaurants_food',
        fulfillmentHint: 'last_mile_food_hot',
        workflowHint: 'order_dispatch_immediate',
        fields: ['avg_prep_time', 'drive_through', 'family_meals', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → required options → optional add-ons → cart → delivery/pickup or dine-in option → payment → live order',
      },
      {
        id: 'cafe',
        name: 'Café',
        icon: 'Coffee',
        categoryId: 'restaurants_food',
        fulfillmentHint: 'last_mile_food_ambient',
        workflowHint: 'order_dispatch_immediate',
        fields: [
          'brewing_methods',
          'wifi_available',
          'coworking_space',
          'seated_capacity',
          'food_menu',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → required options → optional add-ons → cart → delivery/pickup or dine-in option → payment → live order',
      },
      {
        id: 'bakery',
        name: 'Bakery',
        icon: 'CakeSlice',
        categoryId: 'restaurants_food',
        fulfillmentHint: 'last_mile_food_ambient',
        workflowHint: 'order_dispatch_immediate',
        fields: ['bakery_specialties', 'custom_orders', 'advance_order_hrs', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → required options → optional add-ons → cart → delivery/pickup or dine-in option → payment → live order',
      },
      {
        id: 'desserts',
        name: 'Desserts',
        icon: 'IceCream',
        categoryId: 'restaurants_food',
        fulfillmentHint: 'last_mile_food_cold',
        workflowHint: 'order_dispatch_immediate',
        fields: ['dessert_specialties', 'custom_orders', 'dietary_options_cake', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → required options → optional add-ons → cart → delivery/pickup or dine-in option → payment → live order',
      },
      {
        id: 'juice_bar',
        name: 'Juice Bar',
        icon: 'CupSoda',
        categoryId: 'restaurants_food',
        fulfillmentHint: 'last_mile_food_cold',
        workflowHint: 'order_dispatch_immediate',
        fields: ['cold_pressed', 'smoothie_bowls', 'vegan_menu', 'detox_programs'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → required options → optional add-ons → cart → delivery/pickup or dine-in option → payment → live order',
      },
      {
        id: 'cloud_kitchen',
        name: 'Cloud Kitchen',
        icon: 'Flame',
        categoryId: 'restaurants_food',
        fulfillmentHint: 'last_mile_food_hot',
        workflowHint: 'order_dispatch_immediate',
        fields: ['number_of_brands', 'cuisine_types', 'pickup_available', 'avg_prep_time'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → required options → optional add-ons → cart → delivery/pickup or dine-in option → payment → live order',
      },
      {
        id: 'catering',
        name: 'Catering',
        icon: 'CookingPot',
        categoryId: 'restaurants_food',
        fulfillmentHint: 'scheduled_bulk_delivery',
        workflowHint: 'order_dispatch_scheduled',
        fields: [
          'cuisine_types',
          'min_headcount',
          'max_headcount',
          'equipment_provided',
          'staff_included',
          'advance_booking_days',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → required options → optional add-ons → cart → delivery/pickup or dine-in option → payment → live order',
      },
    ],
  },
  {
    id: 'groceries_essentials',
    name: 'Groceries & Essentials',
    icon: 'ShoppingCart',
    color: '#16a34a',
    bg: '#f0fdf4',
    desc: 'Supermarkets, fresh produce, butcheries and organic stores',
    cardKind: 'products',
    etaStyle: 'minutes',
    sort: 11,
    subcategories: [
      {
        id: 'supermarket',
        name: 'Supermarket',
        icon: 'Store',
        categoryId: 'groceries_essentials',
        fulfillmentHint: 'last_mile_grocery',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'min_order',
          'express_delivery',
          'pickup_available',
          'operations_24hr',
          'loyalty_program',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'convenience_store',
        name: 'Convenience Store',
        icon: 'ShoppingBag',
        categoryId: 'groceries_essentials',
        fulfillmentHint: 'last_mile_grocery_express',
        workflowHint: 'order_dispatch_immediate',
        fields: ['min_order', 'operations_24hr', 'express_delivery'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'fresh_produce',
        name: 'Fresh Produce',
        icon: 'Leaf',
        categoryId: 'groceries_essentials',
        fulfillmentHint: 'last_mile_grocery_cold',
        workflowHint: 'order_dispatch_standard',
        fields: ['organic_options', 'farm_direct', 'subscription_boxes', 'weekly_market'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'butchery',
        name: 'Butchery',
        icon: 'Beef',
        categoryId: 'groceries_essentials',
        fulfillmentHint: 'last_mile_grocery_cold',
        workflowHint: 'order_dispatch_standard',
        fields: ['custom_cuts', 'halal_certified', 'vacuum_sealed', 'advance_order_required'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'seafood',
        name: 'Seafood',
        icon: 'Fish',
        categoryId: 'groceries_essentials',
        fulfillmentHint: 'last_mile_grocery_cold',
        workflowHint: 'order_dispatch_standard',
        fields: ['live_seafood', 'on_site_processing', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'organic_store',
        name: 'Organic Store',
        icon: 'Leaf',
        categoryId: 'groceries_essentials',
        fulfillmentHint: 'last_mile_grocery',
        workflowHint: 'order_dispatch_standard',
        fields: ['local_sourcing', 'zero_waste_packaging'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
    ],
  },
  {
    id: 'laundry_cleaning',
    name: 'Laundry & Cleaning',
    icon: 'Sparkles',
    color: '#0891b2',
    bg: '#ecfeff',
    desc: 'Laundry, dry cleaning, ironing, garment care, fumigation and home or office cleaning',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 12,
    subcategories: [
      {
        id: 'laundry',
        name: 'Laundry',
        icon: 'Shirt',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: [
          'pickup_delivery',
          'turnaround_time',
          'per_kg_pricing',
          'per_item_pricing',
          'weight_limit',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'dry_cleaning',
        name: 'Dry Cleaning',
        icon: 'Wind',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: ['pickup_delivery', 'turnaround_time', 'per_item_pricing', 'garment_types'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'ironing',
        name: 'Ironing',
        icon: 'Shirt',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: ['pickup_delivery', 'turnaround_time', 'per_item_pricing'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'home_cleaning',
        name: 'Home Cleaning',
        icon: 'Sparkles',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'one_time_bookings',
          'recurring_sub',
          'equipment_provided',
          'eco_products',
          'min_hours_session',
          'coverage_area_text',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'office_cleaning',
        name: 'Office Cleaning',
        icon: 'Building',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'one_time_bookings',
          'recurring_sub',
          'equipment_provided',
          'eco_products',
          'min_hours_session',
          'coverage_area_text',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'wash_and_fold',
        name: 'Wash and Fold',
        icon: 'Shirt',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: [
          'pickup_delivery',
          'turnaround_time',
          'per_kg_pricing',
          'per_item_pricing',
          'weight_limit',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'stain_removal',
        name: 'Stain Removal',
        icon: 'Sparkles',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: ['pickup_delivery', 'turnaround_time', 'per_item_pricing', 'garment_types'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'clothing_alterations',
        name: 'Clothing Alterations and Repairs',
        icon: 'Scissors',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: ['pickup_delivery', 'turnaround_time', 'per_item_pricing', 'garment_types'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'curtain_cleaning',
        name: 'Curtain Cleaning',
        icon: 'Sparkles',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: ['pickup_delivery', 'turnaround_time', 'per_item_pricing', 'garment_types'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'carpet_cleaning',
        name: 'Carpet Cleaning',
        icon: 'Sparkles',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: ['pickup_delivery', 'turnaround_time', 'per_item_pricing', 'garment_types'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'wedding_gown_cleaning',
        name: 'Wedding Gown Cleaning',
        icon: 'Heart',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: ['pickup_delivery', 'turnaround_time', 'per_item_pricing', 'garment_types'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'corporate_uniform_laundry',
        name: 'Corporate and Uniform Laundry',
        icon: 'Briefcase',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: [
          'pickup_delivery',
          'turnaround_time',
          'per_kg_pricing',
          'per_item_pricing',
          'weight_limit',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'fumigation',
        name: 'Fumigation',
        icon: 'ShieldAlert',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'one_time_bookings',
          'recurring_sub',
          'equipment_provided',
          'eco_products',
          'min_hours_session',
          'coverage_area_text',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'express_laundry',
        name: 'Express Laundry (2-hour service)',
        icon: 'Shirt',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: [
          'pickup_delivery',
          'turnaround_time',
          'per_kg_pricing',
          'per_item_pricing',
          'weight_limit',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'laundry_pickup_delivery',
        name: 'Laundry Pickup and Delivery',
        icon: 'Truck',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: [
          'pickup_delivery',
          'turnaround_time',
          'per_kg_pricing',
          'per_item_pricing',
          'weight_limit',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'garment_care',
        name: 'Garment Care and Finishing',
        icon: 'Shirt',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: ['pickup_delivery', 'turnaround_time', 'per_item_pricing'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
      {
        id: 'laundry_order_tracking',
        name: 'Laundry Order Tracking',
        icon: 'Map',
        categoryId: 'laundry_cleaning',
        fulfillmentHint: 'pickup_dropoff',
        workflowHint: 'scheduled_dispatch',
        fields: [
          'pickup_delivery',
          'turnaround_time',
          'per_kg_pricing',
          'per_item_pricing',
          'weight_limit',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → address → scope/details → schedule → quote or fixed price → confirmation → assigned provider → completion',
      },
    ],
  },
  {
    id: 'marketplace',
    name: 'Marketplace',
    icon: 'Store',
    color: '#4f46e5',
    bg: '#eef2ff',
    desc: 'Home, furniture, appliances, books and general retail',
    cardKind: 'products',
    etaStyle: 'minutes',
    sort: 13,
    subcategories: [
      {
        id: 'home_living',
        name: 'Home & Living',
        icon: 'Home',
        categoryId: 'marketplace',
        fulfillmentHint: 'bulky_last_mile',
        workflowHint: 'order_dispatch_scheduled',
        fields: ['product_description', 'new_or_used', 'fragile_handling', 'return_policy'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'furniture',
        name: 'Furniture',
        icon: 'Armchair',
        categoryId: 'marketplace',
        fulfillmentHint: 'bulky_last_mile',
        workflowHint: 'order_dispatch_scheduled',
        fields: ['product_description', 'new_or_used', 'fragile_handling', 'installation_service'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'appliances',
        name: 'Appliances',
        icon: 'Tv',
        categoryId: 'marketplace',
        fulfillmentHint: 'bulky_last_mile',
        workflowHint: 'order_dispatch_scheduled',
        fields: [
          'product_description',
          'warranty_offered',
          'installation_service',
          'fragile_handling',
          'return_policy',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'decor',
        name: 'Decor',
        icon: 'Palette',
        categoryId: 'marketplace',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['product_description', 'new_or_used', 'fragile_handling', 'gift_wrapping'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'kitchenware',
        name: 'Kitchenware',
        icon: 'ChefHat',
        categoryId: 'marketplace',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['product_description', 'new_or_used', 'return_policy'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'books',
        name: 'Books',
        icon: 'BookOpen',
        categoryId: 'marketplace',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['book_genres', 'new_or_used', 'custom_orders'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'stationery',
        name: 'Stationery',
        icon: 'PenTool',
        categoryId: 'marketplace',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['product_description', 'min_order', 'corporate_billing'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'office_supplies',
        name: 'Office Supplies',
        icon: 'Paperclip',
        categoryId: 'marketplace',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['product_description', 'min_order', 'corporate_billing'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'general_retail',
        name: 'General Retail',
        icon: 'Store',
        categoryId: 'marketplace',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['product_description', 'new_or_used', 'min_order', 'return_policy'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
    ],
  },
  {
    id: 'pharmacy',
    name: 'Pharmacy',
    icon: 'Pills',
    color: '#0d9488',
    bg: '#f0fdfa',
    desc: 'Pharmacy, medical supplies, baby products and supplements',
    cardKind: 'products',
    etaStyle: 'minutes',
    sort: 14,
    subcategories: [
      {
        id: 'pharmacy_retail',
        name: 'Pharmacy',
        icon: 'Pills',
        categoryId: 'pharmacy',
        fulfillmentHint: 'last_mile_pharmacy',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'pharmacist_on_duty',
          'operations_24hr',
          'prescription_delivery',
          'cold_chain_meds',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'medical_supplies',
        name: 'Medical Supplies',
        icon: 'Briefcase',
        categoryId: 'pharmacy',
        fulfillmentHint: 'last_mile_pharmacy',
        workflowHint: 'order_dispatch_standard',
        fields: ['med_supply_types', 'corporate_billing'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'baby_products',
        name: 'Baby Products',
        icon: 'Baby',
        categoryId: 'pharmacy',
        fulfillmentHint: 'last_mile_grocery',
        workflowHint: 'order_dispatch_standard',
        fields: ['baby_product_range', 'subscription_available', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'supplements',
        name: 'Supplements',
        icon: 'Shield',
        categoryId: 'pharmacy',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['supplement_categories', 'authenticity_guarantee'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
    ],
  },
  {
    id: 'health',
    name: 'Health',
    icon: 'Heart',
    color: '#059669',
    bg: '#f0fdf4',
    desc: 'Clinics, telemedicine, labs, mental health and coaching',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 15,
    subcategories: [
      {
        id: 'clinics',
        name: 'Clinics',
        icon: 'Activity',
        categoryId: 'health',
        fulfillmentHint: 'in_clinic_or_home_visit',
        workflowHint: 'booking_dispatch',
        fields: [
          'clinic_specializations',
          'appointment_booking',
          'walk_in_available',
          'home_visits',
          'insurance_accepted',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → provider/location → date/time → intake/preferences → availability → payment/deposit → appointment confirmation',
      },
      {
        id: 'telemedicine',
        name: 'Telemedicine',
        icon: 'Video',
        categoryId: 'health',
        fulfillmentHint: 'digital',
        workflowHint: 'booking_digital',
        fields: ['tele_platforms', 'clinic_specializations', 'available_24hr'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → provider/location → date/time → intake/preferences → availability → payment/deposit → appointment confirmation',
      },
      {
        id: 'labs',
        name: 'Labs',
        icon: 'Droplet',
        categoryId: 'health',
        fulfillmentHint: 'in_lab_or_home_sample',
        workflowHint: 'booking_dispatch',
        fields: ['lab_test_types', 'home_sample_collection', 'results_turnaround_hrs'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → provider/location → date/time → intake/preferences → availability → payment/deposit → appointment confirmation',
      },
      {
        id: 'mental_health',
        name: 'Mental Health (Therapy)',
        icon: 'User',
        categoryId: 'health',
        fulfillmentHint: 'service_dispatch_or_digital',
        workflowHint: 'booking_dispatch',
        fields: ['therapy_types', 'session_format', 'avg_session_duration'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → provider/location → date/time → intake/preferences → availability → payment/deposit → appointment confirmation',
      },
      {
        id: 'coaching',
        name: 'Coaching',
        icon: 'MessageCircle',
        categoryId: 'health',
        fulfillmentHint: 'service_dispatch_or_digital',
        workflowHint: 'booking_dispatch',
        fields: ['coaching_areas', 'session_format', 'avg_session_duration', 'group_sessions'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → provider/location → date/time → intake/preferences → availability → payment/deposit → appointment confirmation',
      },
    ],
  },
  {
    id: 'tech_electronics',
    name: 'Tech & Electronics',
    icon: 'Laptop',
    color: '#2563eb',
    bg: '#eff6ff',
    desc: 'Smartphones, computers, gaming, audio and telecom',
    cardKind: 'products',
    etaStyle: 'minutes',
    sort: 16,
    subcategories: [
      {
        id: 'smartphones',
        name: 'Smartphones',
        icon: 'Smartphone',
        categoryId: 'tech_electronics',
        fulfillmentHint: 'secure_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: [
          'phone_brands',
          'new_or_refurbished',
          'warranty_months',
          'repair_services',
          'trade_in_program',
        ],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'tech_accessories',
        name: 'Accessories',
        icon: 'Usb',
        categoryId: 'tech_electronics',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['product_description', 'warranty_offered', 'min_order'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'computers',
        name: 'Computers',
        icon: 'Laptop',
        categoryId: 'tech_electronics',
        fulfillmentHint: 'secure_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['computer_brands', 'new_or_refurbished', 'warranty_months', 'repair_services'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'gaming',
        name: 'Gaming',
        icon: 'Gamepad2',
        categoryId: 'tech_electronics',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['console_types', 'pre_owned_games', 'gaming_accessories'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'audio',
        name: 'Audio',
        icon: 'Volume2',
        categoryId: 'tech_electronics',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['product_description', 'warranty_offered', 'return_policy'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'telecom_services',
        name: 'Telecom Services',
        icon: 'Wifi',
        categoryId: 'tech_electronics',
        fulfillmentHint: 'standard_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['telecom_services_offered', 'telecom_networks'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
      {
        id: 'smart_devices',
        name: 'Smart Devices',
        icon: 'Cpu',
        categoryId: 'tech_electronics',
        fulfillmentHint: 'secure_last_mile',
        workflowHint: 'order_dispatch_standard',
        fields: ['product_description', 'warranty_offered', 'installation_service'],
        suggestedItemCount: 30,
        defaultWorkflow:
          'Browse → item → variant/quantity → delivery or pickup → eligibility checks where required → cart → payment → dispatch → delivery',
      },
    ],
  },
  {
    id: 'travel_tours',
    name: 'Travel & Tours',
    icon: 'Compass',
    color: '#b45309',
    bg: '#fffbeb',
    desc: 'Safaris, game drives, city tours, cultural and adventure packages',
    cardKind: 'products',
    etaStyle: 'minutes',
    sort: 17,
    subcategories: [
      {
        id: 'safaris',
        name: 'Safaris',
        icon: 'Compass',
        categoryId: 'travel_tours',
        fulfillmentHint: 'safari_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'parks_covered',
          'accommodation_included',
          'meal_plan',
          'min_nights',
          'max_group_size',
          'private_vehicle',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'game_drives',
        name: 'Game Drives',
        icon: 'Eye',
        categoryId: 'travel_tours',
        fulfillmentHint: 'safari_dispatch',
        workflowHint: 'booking_dispatch',
        fields: ['parks_covered', 'max_group_size', 'private_vehicle', 'advance_booking_hrs'],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'luxury_safaris',
        name: 'Luxury Safaris',
        icon: 'Gem',
        categoryId: 'travel_tours',
        fulfillmentHint: 'luxury_safari_dispatch',
        workflowHint: 'booking_dispatch_priority',
        fields: [
          'parks_covered',
          'accommodation_included',
          'meal_plan',
          'min_nights',
          'max_group_size',
          'private_vehicle',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'city_tours',
        name: 'City Tours',
        icon: 'Map',
        categoryId: 'travel_tours',
        fulfillmentHint: 'tour_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'tour_modes',
          'max_group_size',
          'duration_options',
          'guide_included',
          'tour_languages',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'cultural_tours',
        name: 'Cultural Tours',
        icon: 'Users',
        categoryId: 'travel_tours',
        fulfillmentHint: 'tour_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'tour_modes',
          'max_group_size',
          'duration_options',
          'guide_included',
          'tour_languages',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'adventure_tours',
        name: 'Adventure Tours',
        icon: 'Mountain',
        categoryId: 'travel_tours',
        fulfillmentHint: 'tour_dispatch',
        workflowHint: 'booking_dispatch',
        fields: [
          'tour_modes',
          'max_group_size',
          'duration_options',
          'guide_included',
          'equipment_provided',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
      {
        id: 'travel_packages',
        name: 'Travel Packages',
        icon: 'Luggage',
        categoryId: 'travel_tours',
        fulfillmentHint: 'booking_coordination',
        workflowHint: 'booking_dispatch',
        fields: [
          'destinations_text',
          'package_types',
          'flight_included',
          'visa_assistance',
          'tour_languages',
        ],
        suggestedItemCount: 15,
        defaultWorkflow:
          'Select offering → date/time → party/vehicle/group details → availability → price → payment/deposit → confirmation → live status',
      },
    ],
  },
  {
    id: 'vehicle_services',
    name: 'Vehicle Services',
    icon: 'Wrench',
    color: '#475569',
    bg: '#f8fafc',
    desc: 'Car wash, tire service, battery, vehicle assistance and inspection',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 18,
    subcategories: [
      {
        id: 'car_wash',
        name: 'Car Wash',
        icon: 'Droplet',
        categoryId: 'vehicle_services',
        fulfillmentHint: 'in_location_or_mobile',
        workflowHint: 'booking_or_immediate',
        fields: ['wash_types', 'mobile_service', 'subscription_plans', 'advance_booking_hrs'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Browse → select offering → details → schedule/request → confirmation → fulfilment status',
      },
      {
        id: 'tire_service',
        name: 'Tire Service',
        icon: 'Circle',
        categoryId: 'vehicle_services',
        fulfillmentHint: 'mobile_or_in_location',
        workflowHint: 'booking_or_immediate',
        fields: ['tire_brands_text', 'mobile_service', 'emergency_callout', 'available_24hr'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Browse → select offering → details → schedule/request → confirmation → fulfilment status',
      },
      {
        id: 'battery_service',
        name: 'Battery Service',
        icon: 'Zap',
        categoryId: 'vehicle_services',
        fulfillmentHint: 'mobile_service',
        workflowHint: 'booking_or_immediate',
        fields: ['mobile_service', 'emergency_callout', 'available_24hr', 'battery_brands_text'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Browse → select offering → details → schedule/request → confirmation → fulfilment status',
      },
      {
        id: 'vehicle_assistance',
        name: 'Vehicle Assistance',
        icon: 'ShieldAlert',
        categoryId: 'vehicle_services',
        fulfillmentHint: 'emergency_dispatch',
        workflowHint: 'immediate_dispatch',
        fields: [
          'assistance_services',
          'response_time_min',
          'coverage_area_text',
          'available_24hr',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Browse → select offering → details → schedule/request → confirmation → fulfilment status',
      },
      {
        id: 'vehicle_inspection',
        name: 'Vehicle Inspection',
        icon: 'ClipboardCheck',
        categoryId: 'vehicle_services',
        fulfillmentHint: 'mobile_or_in_location',
        workflowHint: 'booking_dispatch',
        fields: ['inspection_types', 'mobile_inspection', 'report_provided', 'duration_min'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Browse → select offering → details → schedule/request → confirmation → fulfilment status',
      },
    ],
  },
  {
    id: 'wellness',
    name: 'Wellness',
    icon: 'Activity',
    color: '#7c3aed',
    bg: '#f5f3ff',
    desc: 'Spa, massage, gym, personal training and wellness coaching',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 19,
    subcategories: [
      {
        id: 'spa',
        name: 'Spa',
        icon: 'Flower',
        categoryId: 'wellness',
        fulfillmentHint: 'in_location_or_home',
        workflowHint: 'booking_dispatch',
        fields: [
          'spa_services',
          'session_durations',
          'home_service',
          'couples_packages',
          'membership_available',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → provider/location → date/time → intake/preferences → availability → payment/deposit → appointment confirmation',
      },
      {
        id: 'massage',
        name: 'Massage',
        icon: 'Sparkles',
        categoryId: 'wellness',
        fulfillmentHint: 'in_location_or_home',
        workflowHint: 'booking_dispatch',
        fields: ['massage_types', 'session_durations', 'home_service', 'couples_packages'],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → provider/location → date/time → intake/preferences → availability → payment/deposit → appointment confirmation',
      },
      {
        id: 'gym',
        name: 'Gym',
        icon: 'Dumbbell',
        categoryId: 'wellness',
        fulfillmentHint: 'in_location',
        workflowHint: 'membership_or_walk_in',
        fields: [
          'gym_facilities',
          'available_24hr',
          'personal_training_available',
          'membership_types',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → provider/location → date/time → intake/preferences → availability → payment/deposit → appointment confirmation',
      },
      {
        id: 'personal_training',
        name: 'Personal Training',
        icon: 'User',
        categoryId: 'wellness',
        fulfillmentHint: 'service_dispatch_or_in_location',
        workflowHint: 'booking_dispatch',
        fields: [
          'training_specializations',
          'session_location',
          'avg_session_duration',
          'group_sessions',
        ],
        suggestedItemCount: 20,
        defaultWorkflow:
          'Select service → provider/location → date/time → intake/preferences → availability → payment/deposit → appointment confirmation',
      },
    ],
  },
  {
    id: 'concierge_services',
    name: 'App Services',
    icon: 'BellRing',
    color: '#b45309',
    bg: '#fffbeb',
    desc: 'Reservations, personal assistance, gift sourcing and VIP support',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 20,
    subcategories: [
      {
        id: 'reservations',
        name: 'Reservations',
        icon: 'CalendarCheck',
        categoryId: 'concierge_services',
        fulfillmentHint: 'service_coordination',
        workflowHint: 'request_dispatch',
        fields: ['reservation_venue_types', 'advance_booking_hrs'],
        suggestedItemCount: 30,
        defaultWorkflow: '',
      },
      {
        id: 'personal_assistance',
        name: 'Personal Assistance',
        icon: 'UserCheck',
        categoryId: 'concierge_services',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'request_dispatch',
        fields: ['response_time_hrs', 'corporate_clients', 'dedicated_account_mgr', 'retainer_ksh'],
        suggestedItemCount: 30,
        defaultWorkflow: '',
      },
      {
        id: 'shopping_assistance',
        name: 'Shopping Assistance',
        icon: 'ShoppingCart',
        categoryId: 'concierge_services',
        fulfillmentHint: 'service_dispatch',
        workflowHint: 'request_dispatch',
        fields: ['response_time_hrs', 'corporate_clients'],
        suggestedItemCount: 30,
        defaultWorkflow: '',
      },
      {
        id: 'gift_sourcing',
        name: 'Gift Sourcing',
        icon: 'Gift',
        categoryId: 'concierge_services',
        fulfillmentHint: 'service_coordination',
        workflowHint: 'request_dispatch',
        fields: ['advance_booking_hrs', 'corporate_clients', 'gift_wrapping'],
        suggestedItemCount: 30,
        defaultWorkflow: '',
      },
      {
        id: 'travel_planning',
        name: 'Travel Planning',
        icon: 'Globe',
        categoryId: 'concierge_services',
        fulfillmentHint: 'service_coordination',
        workflowHint: 'request_dispatch',
        fields: ['destinations_coverage', 'visa_assistance', 'travel_insurance_assist'],
        suggestedItemCount: 30,
        defaultWorkflow: '',
      },
      {
        id: 'property_coordination',
        name: 'Property Coordination',
        icon: 'Home',
        categoryId: 'concierge_services',
        fulfillmentHint: 'service_coordination',
        workflowHint: 'request_dispatch',
        fields: ['coverage_area_text', 'advance_booking_hrs', 'available_24hr'],
        suggestedItemCount: 30,
        defaultWorkflow: '',
      },
      {
        id: 'moving_assistance',
        name: 'Moving Assistance',
        icon: 'Truck',
        categoryId: 'concierge_services',
        fulfillmentHint: 'logistics_coordination',
        workflowHint: 'booking_dispatch',
        fields: [
          'coverage_area_text',
          'insurance_items',
          'advance_booking_hrs',
          'equipment_provided',
        ],
        suggestedItemCount: 30,
        defaultWorkflow: '',
      },
      {
        id: 'cleaning_coordination',
        name: 'Cleaning Coordination',
        icon: 'Brush',
        categoryId: 'concierge_services',
        fulfillmentHint: 'service_coordination',
        workflowHint: 'booking_dispatch',
        fields: ['coverage_area_text', 'recurring_sub', 'eco_products', 'advance_booking_hrs'],
        suggestedItemCount: 30,
        defaultWorkflow: '',
      },
      {
        id: 'vip_assistance',
        name: 'VIP Assistance',
        icon: 'Crown',
        categoryId: 'concierge_services',
        fulfillmentHint: 'priority_service_dispatch',
        workflowHint: 'request_dispatch_priority',
        fields: ['vip_services_text', 'available_24hr', 'dedicated_account_mgr', 'retainer_model'],
        suggestedItemCount: 30,
        defaultWorkflow: '',
      },
    ],
  },
  {
    id: 'logistics_shipping',
    name: 'Logistics & Shipping',
    icon: 'Ship',
    color: '#0d9488',
    bg: '#f0fdfa',
    desc: 'On-demand courier, cargo freight, container shipping and warehousing',
    cardKind: 'services',
    etaStyle: 'turnaround',
    sort: 21,
    subcategories: [
      {
        id: 'sea_freight',
        name: 'Sea Freight',
        icon: 'Ship',
        categoryId: 'logistics_shipping',
        fulfillmentHint: 'sea_cargo',
        workflowHint: 'freight_dispatch',
        fields: [
          'shipping_ways',
          'price_per_container',
          'price_per_cbm',
          'price_per_kg',
          'port_to_warehouse_transport',
          'warehouse_to_client_transport',
          'shipping_times',
          'insurance_included',
        ],
        suggestedItemCount: 10,
        defaultWorkflow:
          'Shipment quote → cargo details → origin/destination → dimensions/weight → documentation → pickup → tracking → delivery',
      },
      {
        id: 'air_freight',
        name: 'Air Freight',
        icon: 'Plane',
        categoryId: 'logistics_shipping',
        fulfillmentHint: 'air_cargo',
        workflowHint: 'freight_dispatch',
        fields: [
          'shipping_ways',
          'price_per_cbm',
          'price_per_kg',
          'port_to_warehouse_transport',
          'warehouse_to_client_transport',
          'shipping_times',
          'custom_clearance',
          'insurance_included',
        ],
        suggestedItemCount: 10,
        defaultWorkflow:
          'Shipment quote → cargo details → origin/destination → dimensions/weight → documentation → pickup → tracking → delivery',
      },
      {
        id: 'road_freight',
        name: 'Road Freight & Trucking',
        icon: 'Truck',
        categoryId: 'logistics_shipping',
        fulfillmentHint: 'road_cargo',
        workflowHint: 'freight_dispatch',
        fields: [
          'shipping_ways',
          'price_per_container',
          'price_per_cbm',
          'price_per_kg',
          'port_to_warehouse_transport',
          'warehouse_to_client_transport',
          'shipping_times',
          'fleet_size',
        ],
        suggestedItemCount: 10,
        defaultWorkflow:
          'Shipment quote → cargo details → origin/destination → dimensions/weight → documentation → pickup → tracking → delivery',
      },
      {
        id: 'warehousing',
        name: 'Warehousing & Storage',
        icon: 'Warehouse',
        categoryId: 'logistics_shipping',
        fulfillmentHint: 'storage_fulfillment',
        workflowHint: 'storage_dispatch',
        fields: [
          'price_per_sqm',
          'price_per_sqft',
          'warehouse_capacity_sqft',
          'insurance_included',
          'operating_hours_text',
        ],
        suggestedItemCount: 10,
        defaultWorkflow:
          'Shipment quote → cargo details → origin/destination → dimensions/weight → documentation → pickup → tracking → delivery',
      },
    ],
  },
] as const;

type MasterCategory = {
  id: string;
  name: string;
  desc: string;
  new?: {
    icon: string;
    color: string;
    bg: string;
    image: string;
    cardKind: string;
    etaStyle: string;
  };
  subcategories: {
    id: string;
    name: string;
    base: string;
    group?: string;
    /** Setup fields of its own, in place of its base's (a tailor keeps garment fields on made-to-order work). */
    fields?: string[];
    addFields?: string[];
  }[];
};

const PROFILE_SUBCATEGORIES = new Map(
  PROFILE_TAXONOMY.flatMap((category) => category.subcategories).map((sub) => [sub.id, sub]),
);

/** NexG's 21 categories, in display order, with their subcategories. */
export const MERCHANT_TAXONOMY: readonly MerchantCategory[] = (
  master.categories as MasterCategory[]
).map((entry, index) => {
  const audited = PROFILE_TAXONOMY.find((category) => category.id === entry.id);
  const meta = audited ?? {
    icon: entry.new!.icon,
    color: entry.new!.color,
    bg: entry.new!.bg,
    cardKind: entry.new!.cardKind as MerchantCategory['cardKind'],
    etaStyle: entry.new!.etaStyle as MerchantCategory['etaStyle'],
  };
  return {
    id: entry.id,
    name: entry.name,
    icon: meta.icon,
    color: meta.color,
    bg: meta.bg,
    desc: entry.desc,
    cardKind: meta.cardKind,
    etaStyle: meta.etaStyle,
    ...(audited?.prepTimeRequired !== undefined
      ? { prepTimeRequired: audited.prepTimeRequired }
      : {}),
    sort: index + 1,
    subcategories: entry.subcategories.map((sub) => {
      const base = PROFILE_SUBCATEGORIES.get(sub.base);
      if (!base) throw new Error(`Subcategory ${sub.id} has no base profile ${sub.base}.`);
      return {
        ...base,
        id: sub.id,
        name: sub.name,
        categoryId: entry.id,
        fields: [
          ...(sub.fields ?? base.fields),
          ...(sub.addFields ?? []).filter((field) => !(sub.fields ?? base.fields).includes(field)),
        ],
        ...(sub.group ? { group: sub.group } : {}),
      };
    }),
  };
});

/**
 * Every subcategory an application may carry → its category: the current list,
 * plus the retired subcategories under the category they were captured in.
 * Applications are history, so a retired specialty stays valid there.
 */
export const KNOWN_SUBCATEGORY_CATEGORY: ReadonlyMap<string, string> = new Map([
  ...PROFILE_TAXONOMY.flatMap((category) =>
    category.subcategories.map((sub) => [sub.id, category.id] as const),
  ),
  ...MERCHANT_TAXONOMY.flatMap((category) =>
    category.subcategories.map((sub) => [sub.id, category.id] as const),
  ),
]);
/** Every category an application may carry: the 21 current ones and the retired ones. */
export const KNOWN_CATEGORY_IDS: ReadonlySet<string> = new Set(KNOWN_SUBCATEGORY_CATEGORY.values());

/** Retired category id → the category that replaced it (owner, 16 Nov 2026). */
export const RETIRED_CATEGORY_MAP: Readonly<Record<string, string>> = master.retiredCategories;
/** Retired subcategory id → the subcategory that replaced it (owner, 16 Nov 2026). */
export const RETIRED_SUBCATEGORY_MAP: Readonly<Record<string, string>> =
  master.retiredSubcategories;

/** Legacy alias map to guarantee 100% backward compatibility */
const LEGACY_CATEGORY_MAP: Record<string, string> = {
  ...master.retiredCategories,
  restaurant: 'restaurants_food',
  supermarket: 'groceries_essentials',
  pharmacy: 'pharmacy',
  beauty_fashion: 'beauty',
  bar_liquor: 'alcohol_beverages',
  florist: 'flowers_gifts',
  laundry: 'laundry_cleaning',
  gift_shop: 'flowers_gifts',
  airport: 'airport_transfers',
};

const NEW_CATEGORY_IMAGES = Object.fromEntries(
  (master.categories as MasterCategory[])
    .filter((category) => category.new)
    .map((category) => [category.id, `/images/categories/${category.new!.image}.jpg`]),
);

/**
 * Authoritative map linking each vertical / category to its unique CC0 photograph.
 * Includes both canonical IDs and legacy aliases.
 */
export const CATEGORY_IMAGE_MAP: Readonly<Record<string, string>> = {
  adults_only: '/images/categories/adults-only.jpg',
  airport_transfers: '/images/categories/airport.jpg',
  airport: '/images/categories/airport.jpg',
  alcohol_beverages: '/images/categories/drinks.jpg',
  bar_liquor: '/images/categories/drinks.jpg',
  beauty: '/images/categories/beauty.jpg',
  beauty_fashion: '/images/categories/beauty.jpg',
  concierge_services: '/images/categories/concierge.jpg',
  experiences: '/images/categories/experiences.jpg',
  fashion_apparel: '/images/categories/fashion.jpg',
  financial_services: '/images/categories/financial-services.jpg',
  flowers_gifts: '/images/categories/flowers.jpg',
  florist: '/images/categories/flowers.jpg',
  gift_shop: '/images/categories/gifts.jpg',
  groceries_essentials: '/images/categories/groceries.jpg',
  supermarket: '/images/categories/groceries.jpg',
  health: '/images/categories/health.jpg',
  laundry_cleaning: '/images/categories/laundry.jpg',
  laundry: '/images/categories/laundry.jpg',
  logistics_shipping: '/images/categories/logistics.jpg',
  marketplace: '/images/categories/marketplace.jpg',
  pharmacy: '/images/categories/pharmacy.jpg',
  restaurants_food: '/images/categories/restaurants.jpg',
  restaurant: '/images/categories/restaurants.jpg',
  tech_electronics: '/images/categories/tech.jpg',
  travel_tours: '/images/categories/travel-tours.jpg',
  vehicle_rentals: '/images/categories/vehicle-rentals.jpg',
  vehicle_services: '/images/categories/vehicle-services.jpg',
  wellness: '/images/categories/wellness.jpg',
  ...NEW_CATEGORY_IMAGES,
};

/**
 * Get the unique photograph URL for a category ID or legacy alias.
 */
export function getCategoryImage(catId: string): string {
  const normalizedId = LEGACY_CATEGORY_MAP[catId] || catId;
  return (
    CATEGORY_IMAGE_MAP[normalizedId] ||
    CATEGORY_IMAGE_MAP[catId] ||
    '/images/categories/restaurants.jpg'
  );
}

/** The 21 categories with attached image paths */
export const ALL_CATEGORIES: readonly MerchantCategory[] = MERCHANT_TAXONOMY.map((cat) => ({
  ...cat,
  image: getCategoryImage(cat.id),
}));

/** Flat list of all subcategories */
export const ALL_SUBCATEGORIES: readonly MerchantSubcategory[] = MERCHANT_TAXONOMY.flatMap(
  (cat) => cat.subcategories,
);

/**
 * Look up a category by ID or legacy alias.
 */
export function getCategoryById(id: string): MerchantCategory | undefined {
  const normalizedId = LEGACY_CATEGORY_MAP[id] || id;
  const found = MERCHANT_TAXONOMY.find((cat) => cat.id === normalizedId);
  if (!found) return undefined;
  return {
    ...found,
    image: found.image || getCategoryImage(found.id),
  };
}

/**
 * The current category id for any key a record may carry: a current id, a
 * legacy enum value ('restaurant') or a retired category ('health' →
 * 'pharmacy', 'other' → 'marketplace'). Undefined for an unknown key.
 */
export function currentCategoryId(key: string | null | undefined): string | undefined {
  return key ? getCategoryById(key)?.id : undefined;
}

/** The category's current name for any key a record may carry; undefined if unknown. */
export function categoryName(key: string | null | undefined): string | undefined {
  return key ? getCategoryById(key)?.name : undefined;
}

/**
 * Every category key a record may carry (current ids, legacy enum values and
 * retired categories) → the current category name. For lookup tables that
 * index by key.
 */
export const CATEGORY_KEY_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  [...MERCHANT_TAXONOMY.map((category) => category.id), ...Object.keys(LEGACY_CATEGORY_MAP)]
    .map((key) => [key, getCategoryById(key)?.name] as const)
    .filter((entry): entry is readonly [string, string] => entry[1] !== undefined),
);

/**
 * Look up a subcategory by ID.
 */
export function getSubcategoryById(id: string): MerchantSubcategory | undefined {
  return ALL_SUBCATEGORIES.find((sub) => sub.id === id) ?? PROFILE_SUBCATEGORIES.get(id);
}

/** A subcategory as its picker shows it: "Spa & Massage · Swedish" when it has a group. */
export function subcategoryLabel(sub: Pick<MerchantSubcategory, 'name' | 'group'>): string {
  return sub.group ? `${sub.group} · ${sub.name}` : sub.name;
}

/**
 * Get all subcategories for a given category ID or alias.
 */
export function getSubcategoriesForCategory(catId: string): readonly MerchantSubcategory[] {
  const cat = getCategoryById(catId);
  return cat ? cat.subcategories : [];
}

/**
 * Get the parent category for a given subcategory ID.
 */
export function getCategoryForSubcategory(subId: string): MerchantCategory | undefined {
  const sub = getSubcategoryById(subId);
  if (!sub) return undefined;
  return getCategoryById(sub.categoryId);
}

/**
 * Search categories and subcategories by keyword or query string.
 */
export function searchTaxonomy(query: string): {
  categories: MerchantCategory[];
  subcategories: MerchantSubcategory[];
} {
  const q = query.trim().toLowerCase();
  if (!q) return { categories: [...MERCHANT_TAXONOMY], subcategories: [...ALL_SUBCATEGORIES] };

  const matchedCategories = MERCHANT_TAXONOMY.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.desc.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q),
  );

  const matchedSubcategories = ALL_SUBCATEGORIES.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.id.toLowerCase().includes(q) ||
      s.fulfillmentHint.toLowerCase().includes(q) ||
      s.workflowHint.toLowerCase().includes(q) ||
      s.fields.some(
        (f) => f.toLowerCase().includes(q) || f.replace(/_/g, ' ').toLowerCase().includes(q),
      ) ||
      s.defaultWorkflow.toLowerCase().includes(q),
  );

  return {
    categories: matchedCategories,
    subcategories: matchedSubcategories,
  };
}

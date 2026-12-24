// OURS (2026-12-24): when people in the UK search Google for each trade, month
// by month. The guide at /guides/when-uk-customers-search/ prints it.
//
// Where it comes from: Google Ads' monthly search estimates for the UK, 2022 to
// 2025, read through OpenSEO on 24/12/2026. Each month was compared with the
// twelve months around it, so growth over the years doesn't look like a season,
// then the four years were averaged. 100 is an average month. We print these
// rounded sums and never Google's own figures: our supplier's terms don't let us
// pass its data on.
//
// - busy: at least 15% above average, and at least 10% up in three of the years.
// - quiet: the same, the other way round.
// - Left out: "hairdresser" (it jumped sixfold in one month, which isn't a
//   season), and "physio", "cafes" and others with gaps in the four years.

export const SEARCHES_CHECKED = '24/12/2026';

// [trade, what people type, its guide, January to December, busy, quiet].
// Months are 0 for January to 11 for December.
export const searches = [
  {
    name: 'Building and home repairs',
    rows: [
      ['Builders', 'builder near me', 'builders', [125, 110, 105, 95, 100, 95, 105, 100, 90, 110, 95, 75], [0], [11]],
      ['Loft conversions', 'loft conversion', 'builders', [135, 115, 110, 105, 100, 80, 85, 85, 110, 95, 95, 90], [0], [5, 6]],
      ['Electricians', 'electrician near me', 'tradespeople', [120, 100, 105, 85, 85, 85, 90, 100, 105, 120, 120, 95], [0, 9, 10], [4, 5]],
      ['Plumbers', 'plumber near me', 'tradespeople', [110, 95, 105, 90, 90, 85, 90, 95, 105, 115, 110, 105], [9], []],
      ['Boiler servicing', 'boiler service', 'tradespeople', [125, 90, 90, 75, 70, 65, 70, 90, 135, 150, 140, 100], [0, 8, 9, 10], [3, 4, 5, 6]],
      ['Boiler repairs', 'boiler repair', 'tradespeople', [140, 100, 110, 90, 75, 65, 60, 65, 105, 125, 130, 140], [0, 10, 11], [4, 5, 6, 7]],
      ['Drain unblocking', 'drain unblocking near me', 'tradespeople', [115, 120, 130, 115, 105, 90, 80, 75, 85, 90, 90, 100], [1, 2], [6, 7]],
      ['Roofers', 'roofer near me', 'roofers', [130, 120, 100, 80, 80, 75, 85, 90, 105, 125, 125, 85], [0, 9], [3, 4, 5]],
      ['Gutter cleaning', 'gutter cleaning near me', 'roofers', [100, 80, 90, 90, 105, 85, 85, 85, 120, 150, 135, 75], [8, 9, 10], [1, 5, 11]],
      ['Chimney sweeps', 'chimney sweep near me', '', [85, 60, 50, 45, 40, 45, 65, 115, 225, 205, 175, 90], [8, 9, 10], [1, 2, 3, 4, 5, 6]],
      ['Painters and decorators', 'painter and decorator near me', 'tradespeople', [110, 110, 110, 110, 115, 100, 105, 105, 105, 105, 80, 45], [], [10, 11]],
      ['Handyman services', 'handyman near me', 'tradespeople', [90, 95, 105, 95, 100, 95, 110, 115, 105, 115, 105, 70], [], [11]],
      ['Locksmiths', 'locksmith near me', '', [85, 100, 105, 120, 110, 100, 100, 100, 100, 100, 90, 85], [], []],
    ],
  },
  {
    name: 'Home, garden and moving',
    rows: [
      ['Gardeners', 'gardener near me', 'gardeners-and-landscapers', [45, 70, 115, 150, 210, 155, 120, 115, 85, 65, 40, 25], [2, 3, 4, 5, 6, 7], [0, 1, 9, 10, 11]],
      ['Landscapers', 'landscaper near me', 'gardeners-and-landscapers', [115, 125, 125, 130, 125, 95, 95, 90, 80, 90, 70, 60], [1, 2, 3, 4], [8, 10, 11]],
      ['Tree surgeons', 'tree surgeon near me', 'gardeners-and-landscapers', [100, 105, 105, 95, 110, 110, 105, 120, 120, 105, 80, 50], [7, 8], [10, 11]],
      ['Garden centres', 'garden centre near me', 'independent-shops', [50, 70, 125, 160, 165, 120, 105, 105, 75, 80, 80, 75], [2, 3, 4, 5], [0, 1, 8, 9, 10, 11]],
      ['Skip hire', 'skip hire near me', '', [80, 90, 120, 135, 140, 115, 115, 115, 95, 85, 70, 45], [2, 3, 4], [0, 10, 11]],
      ['Window cleaners', 'window cleaner near me', '', [80, 90, 110, 110, 125, 120, 110, 115, 115, 100, 80, 50], [4, 5], [0, 10, 11]],
      ['Cleaners', 'cleaner near me', '', [95, 95, 105, 100, 105, 100, 115, 110, 110, 105, 95, 70], [], [11]],
      ['Carpet cleaning', 'carpet cleaning near me', '', [90, 100, 95, 90, 100, 95, 110, 110, 105, 125, 105, 70], [9], [11]],
      ['Pest control', 'pest control near me', '', [100, 85, 90, 85, 105, 110, 125, 120, 100, 110, 105, 80], [6, 7], [3, 11]],
      ['Removals', 'removal companies near me', 'hauliers-and-couriers', [100, 90, 105, 90, 105, 100, 110, 120, 100, 115, 105, 70], [7], [11]],
      ['House clearance', 'house clearance near me', '', [110, 110, 115, 110, 100, 100, 100, 110, 100, 85, 90, 65], [], [11]],
    ],
  },
  {
    name: 'Food and drink',
    rows: [
      ['Restaurants', 'restaurants near me', 'restaurants-and-cafes', [90, 95, 95, 90, 95, 90, 110, 115, 100, 120, 105, 95], [9], []],
      ['Pubs', 'pubs near me', 'pubs', [80, 80, 95, 105, 105, 100, 110, 115, 95, 110, 100, 100], [7], [0, 1]],
      ['Sunday roasts', 'sunday roast near me', 'pubs', [85, 90, 115, 95, 80, 80, 90, 105, 120, 150, 120, 65], [2, 8, 9, 10], [0, 4, 5, 11]],
      ['Afternoon tea', 'afternoon tea near me', 'restaurants-and-cafes', [90, 115, 165, 90, 90, 90, 100, 105, 85, 90, 90, 85], [1, 2], [8, 11]],
      ['Bakeries', 'bakery near me', 'restaurants-and-cafes', [85, 95, 95, 100, 100, 95, 110, 115, 105, 120, 95, 85], [9], [0, 11]],
      ['Butchers', 'butchers near me', 'butchers-and-farm-shops', [90, 80, 90, 95, 100, 100, 100, 110, 95, 105, 105, 130], [11], [1]],
      ['Farm shops', 'farm shop near me', 'butchers-and-farm-shops', [75, 85, 95, 100, 115, 105, 115, 140, 100, 105, 85, 90], [6, 7], [0, 1]],
      ['Caterers', 'caterers near me', '', [115, 115, 110, 100, 125, 100, 100, 115, 80, 75, 110, 55], [7], [9, 11]],
    ],
  },
  {
    name: 'Hair, beauty and fitness',
    rows: [
      ['Barbers', 'barbers near me', 'hair-and-beauty-salons', [90, 85, 95, 105, 100, 100, 105, 105, 105, 110, 100, 100], [], []],
      ['Beauty salons', 'beauty salon near me', 'hair-and-beauty-salons', [90, 80, 100, 105, 115, 110, 125, 130, 90, 95, 80, 80], [4, 6, 7], [1, 10, 11]],
      ['Nail salons', 'nail salon near me', 'hair-and-beauty-salons', [80, 75, 85, 95, 115, 115, 140, 125, 90, 85, 80, 115], [6, 7], [0, 1, 2, 10]],
      ['Tattoo studios', 'tattoo shops near me', '', [90, 85, 90, 90, 115, 115, 130, 125, 110, 95, 75, 75], [4, 5, 6, 7], [10, 11]],
      ['Gyms', 'gym near me', 'gyms-and-studios', [135, 95, 90, 90, 90, 90, 100, 105, 105, 110, 100, 90], [0], []],
      ['Personal trainers', 'personal trainer near me', 'gyms-and-studios', [115, 95, 95, 105, 110, 110, 105, 100, 95, 95, 90, 85], [], []],
      ['Yoga classes', 'yoga classes near me', 'gyms-and-studios', [135, 105, 100, 90, 90, 85, 105, 115, 105, 105, 90, 70], [0, 7], [11]],
    ],
  },
  {
    name: 'Health and care',
    rows: [
      ['Dentists', 'dentist near me', 'dental-practices', [115, 100, 100, 100, 95, 95, 100, 100, 100, 100, 105, 80], [0], [11]],
      ['Opticians', 'opticians near me', 'opticians', [110, 100, 105, 95, 100, 95, 100, 105, 110, 105, 100, 70], [], [11]],
      ['Chiropractors', 'chiropractor near me', 'osteopaths-and-chiropractors', [90, 95, 105, 105, 105, 100, 110, 115, 100, 100, 95, 75], [7], [11]],
      ['Therapists', 'therapist near me', 'therapists-and-counsellors', [120, 100, 100, 90, 95, 90, 100, 100, 105, 110, 95, 80], [0], [11]],
      ['Care homes', 'care homes near me', 'care-homes', [120, 105, 110, 100, 100, 95, 90, 90, 100, 105, 100, 80], [0], [11]],
      ['Vets', 'vet near me', 'vets', [105, 85, 90, 90, 105, 100, 115, 120, 110, 105, 95, 85], [6, 7], [1]],
    ],
  },
  {
    name: 'Shops and local services',
    rows: [
      ['Florists', 'florist near me', 'independent-shops', [95, 145, 135, 85, 90, 85, 105, 100, 90, 90, 90, 95], [1, 2], [3]],
      ['Flower delivery', 'flower delivery', 'independent-shops', [100, 145, 190, 80, 90, 80, 90, 80, 85, 85, 85, 90], [1, 2], [3, 5, 7, 8, 9, 10]],
      ['Gift shops', 'gift shops near me', 'independent-shops', [65, 80, 85, 85, 95, 100, 115, 130, 105, 105, 95, 145], [7, 11], [0, 1, 2, 3]],
      ['Jewellers', 'jewellers near me', 'independent-shops', [95, 85, 90, 90, 90, 90, 110, 120, 95, 95, 100, 140], [7, 11], []],
      ['Bookshops', 'book shop near me', 'independent-shops', [90, 85, 95, 85, 85, 85, 105, 130, 105, 120, 90, 130], [7, 11], [4]],
      ['Furniture shops', 'furniture shops near me', 'bed-and-furniture-shops', [115, 100, 100, 95, 85, 85, 100, 105, 105, 115, 105, 90], [9], [5]],
      ['Bed shops', 'bed shop near me', 'bed-and-furniture-shops', [115, 90, 85, 90, 85, 85, 95, 115, 115, 120, 105, 95], [0, 7, 8, 9], [4, 5]],
      ['Carpet shops', 'carpet shop near me', '', [110, 95, 105, 95, 90, 80, 100, 110, 110, 120, 120, 75], [9, 10], [5, 11]],
      ['Kitchen showrooms', 'kitchen showroom near me', 'kitchen-and-bathroom-showrooms', [140, 120, 110, 90, 95, 95, 95, 100, 105, 115, 90, 55], [0, 1], [11]],
      ['Bike shops', 'bike shop near me', 'independent-shops', [75, 70, 95, 115, 125, 130, 120, 130, 110, 100, 80, 65], [4, 5, 6, 7], [0, 1, 10, 11]],
      ['Tailors', 'tailor near me', '', [95, 85, 95, 100, 110, 105, 105, 110, 105, 105, 105, 80], [], [1, 11]],
      ['Dry cleaners', 'dry cleaners near me', '', [90, 85, 95, 90, 95, 95, 100, 110, 115, 120, 110, 90], [9], [1]],
      ['Launderettes', 'launderette near me', '', [105, 85, 85, 85, 85, 80, 95, 105, 105, 120, 130, 120], [9, 10, 11], [1, 2, 3, 5]],
      ['Computer repairs', 'computer repair near me', 'it-support', [115, 100, 100, 85, 90, 85, 95, 100, 105, 120, 110, 90], [0, 9], [5]],
    ],
  },
  {
    name: 'Cars and driving',
    rows: [
      ['MOTs', 'mot near me', 'garages', [110, 90, 115, 70, 75, 80, 90, 115, 135, 130, 105, 80], [2, 8, 9], [3, 4, 5, 11]],
      ['Garages', 'car garage near me', 'garages', [110, 95, 100, 90, 100, 100, 105, 115, 100, 100, 95, 95], [], []],
      ['Tyres', 'tyres near me', 'garages', [110, 95, 105, 95, 100, 90, 100, 100, 100, 105, 110, 100], [], []],
      ['Car washes', 'car wash near me', '', [125, 105, 105, 105, 125, 115, 100, 110, 75, 75, 75, 85], [0, 4], [8, 9, 10]],
      ['Driving lessons', 'driving lessons near me', 'driving-instructors', [125, 100, 110, 95, 95, 100, 105, 105, 105, 95, 90, 70], [0], [11]],
    ],
  },
  {
    name: 'Children and learning',
    rows: [
      ['Nurseries', 'nursery near me', 'nurseries-and-childminders', [125, 100, 120, 100, 105, 100, 100, 90, 115, 95, 90, 65], [0, 2, 8], [11]],
      ['Childminders', 'childminder near me', 'nurseries-and-childminders', [130, 105, 105, 90, 100, 100, 100, 100, 115, 100, 90, 65], [0, 8], [11]],
      ['Tutors', 'tutor near me', 'tutors', [125, 105, 110, 75, 85, 80, 90, 85, 160, 110, 105, 65], [0, 8], [3, 5, 11]],
      ['Swimming lessons', 'swimming lessons near me', 'childrens-classes', [115, 100, 105, 100, 105, 105, 130, 120, 125, 80, 70, 50], [0, 6, 7, 8], [9, 10, 11]],
      ['Soft play', 'soft play near me', 'childrens-classes', [125, 130, 90, 105, 85, 65, 100, 115, 90, 105, 95, 90], [0, 1], [5]],
    ],
  },
  {
    name: 'Weddings, parties and days out',
    rows: [
      ['Wedding venues', 'wedding venues near me', 'photographers-and-weddings', [130, 90, 90, 95, 100, 95, 110, 125, 105, 95, 80, 75], [0, 7], [10, 11]],
      ['Wedding photographers', 'wedding photographer', 'photographers-and-weddings', [140, 115, 105, 100, 105, 95, 100, 95, 95, 105, 75, 60], [0, 1], [10, 11]],
      ['Photographers', 'photographer near me', 'photographers-and-weddings', [120, 105, 100, 90, 95, 90, 95, 95, 100, 110, 115, 90], [0], []],
      ['Party venues', 'party venues near me', '', [160, 110, 100, 90, 90, 90, 100, 110, 120, 95, 80, 60], [0, 8], [10, 11]],
      ['Birthday cakes', 'birthday cake near me', '', [110, 100, 105, 90, 100, 100, 95, 100, 105, 115, 95, 80], [], [11]],
      ['Days out', 'days out near me', 'visitor-attractions', [60, 80, 85, 130, 130, 105, 160, 235, 70, 75, 35, 35], [3, 4, 6, 7], [0, 1, 8, 9, 10, 11]],
    ],
  },
  {
    name: 'Travel and places to stay',
    rows: [
      ['Hotels', 'hotels near me', 'bnbs-and-holiday-lets', [100, 95, 90, 90, 90, 90, 105, 105, 100, 130, 105, 95], [9], []],
      ['B&Bs', 'bed and breakfast near me', 'bnbs-and-holiday-lets', [85, 85, 105, 105, 110, 110, 125, 145, 90, 85, 90, 70], [7], [1, 9, 11]],
      ['Holiday cottages', 'holiday cottages', 'bnbs-and-holiday-lets', [140, 105, 105, 100, 105, 100, 120, 120, 90, 85, 60, 60], [0, 6, 7], [10, 11]],
      ['Glamping', 'glamping', 'bnbs-and-holiday-lets', [90, 80, 95, 120, 120, 120, 155, 170, 85, 70, 50, 50], [4, 5, 6, 7], [1, 9, 10, 11]],
      ['Travel agents', 'travel agents near me', 'travel-agents', [130, 100, 100, 100, 110, 115, 115, 115, 100, 85, 70, 65], [0], [10, 11]],
    ],
  },
  {
    name: 'Money, property and legal',
    rows: [
      ['Accountants', 'accountant near me', 'accountants', [130, 115, 110, 90, 90, 85, 85, 90, 95, 100, 125, 80], [0], [5, 11]],
      ['Bookkeepers', 'bookkeeper near me', 'accountants', [135, 110, 120, 100, 90, 95, 90, 85, 105, 105, 95, 70], [0, 2], [7, 11]],
      ['Mortgage advisers', 'mortgage advisor near me', 'mortgage-brokers', [135, 110, 110, 100, 100, 100, 90, 115, 95, 90, 80, 65], [0], [10, 11]],
      ['Estate agents', 'estate agents near me', 'estate-agents', [115, 110, 110, 100, 105, 105, 105, 110, 105, 95, 75, 65], [0], [10, 11]],
      ['Letting agents', 'letting agents near me', 'letting-agents', [110, 100, 105, 95, 100, 100, 110, 115, 105, 95, 95, 70], [], [11]],
      ['Solicitors', 'solicitors near me', 'law-firms', [110, 105, 110, 95, 100, 95, 100, 105, 105, 110, 95, 70], [], [11]],
    ],
  },
  {
    name: 'Pets',
    rows: [
      ['Dog groomers', 'dog groomers near me', 'pet-businesses', [100, 90, 105, 105, 115, 110, 110, 115, 95, 95, 90, 75], [], [11]],
      ['Dog walkers', 'dog walker near me', 'pet-businesses', [125, 100, 100, 90, 95, 90, 90, 105, 110, 110, 100, 75], [0], [11]],
      ['Boarding kennels', 'boarding kennels near me', 'pet-businesses', [95, 90, 110, 110, 135, 130, 140, 120, 85, 70, 60, 55], [4, 5, 6, 7], [9, 10, 11]],
    ],
  },
];

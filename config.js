// Sari raqam LAKH mein: 100 = 1 Cr
module.exports = {
  name: 'PAK PREMIER AUCTION',
  purse: 10000,      // 100 Cr har team
  maxSquad: 20,
  maxOverseas: 6,
  timer: 30,         // seconds
  increment: (bid) => (bid < 200 ? 10 : bid < 1000 ? 50 : 100),
  teams: ['Lahore Qalandars', 'Karachi Kings', 'Islamabad United', 'Peshawar Zalmi',
    'Quetta Gladiators', 'Multan Sultans', 'Hyderabad', 'Rawalpindi'],
};

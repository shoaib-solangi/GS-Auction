// Sari raqam LAKH mein: 100 = 1 Cr
module.exports = {
  name: 'PAK PREMIER AUCTION',
  purse: 5000,       // 50 Cr har team
  maxSquad: 20,
  maxOverseas: 6,
  timer: 30,         // seconds
  increment: (bid) => (bid < 200 ? 10 : bid < 1000 ? 20 : 50), // quick Bid button
  teams: ['Lahore Qalandars', 'Karachi Kings', 'Islamabad United', 'Peshawar Zalmi',
    'Quetta Gladiators', 'Multan Sultans', 'Hyderabad', 'Rawalpindi'],
};

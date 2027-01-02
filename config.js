// Sari raqam LAKH mein: 100 = 1 Cr
module.exports = {
  name: 'PAK PREMIER AUCTION',
  purse: 5050,       // 50.5 Cr har team
  admins: [],        // 3 admins ki Discord user IDs; khali = Administrator permission
  maxSquad: 20,
  maxOverseas: 4,
  timer: 30,         // seconds
  increment: (bid) => (bid < 200 ? 10 : bid < 1000 ? 20 : 50), // quick Bid button
  teams: ['Lahore Qalandars', 'Karachi Kings', 'Islamabad United', 'Peshawar Zalmi',
    'Quetta Gladiators', 'Multan Sultans', 'Hyderabad', 'Rawalpindi'],
};

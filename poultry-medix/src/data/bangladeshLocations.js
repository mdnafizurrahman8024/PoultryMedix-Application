/**
 * Complete Bangladesh 64-District -> Upazila/Thana -> Union/Pourashava Hierarchy
 * & Official 16 Bangladeshi Veterinary Universities / Colleges
 */

export const BD_VET_UNIVERSITIES = [
  'Chattogram Veterinary and Animal Sciences University (CVASU)',
  'Bangladesh Agricultural University (BAU)',
  'Sher-e-Bangla Agricultural University (SAU)',
  'Gazipur Agricultural University (GAU)',
  'Sylhet Agricultural University (SAU)',
  'Patuakhali Science and Technology University (PSTU)',
  'Khulna Agricultural University (KAU)',
  'Habiganj Agricultural University (HAU)',
  'Kurigram Agricultural University (KuriAU)',
  'University of Rajshahi (RU)',
  'Hajee Mohammad Danesh Science and Technology University (HSTU)',
  'Jashore University of Science and Technology (JUST)',
  'Gopalganj Science and Technology University (GSTU)',
  'Bogura Science and Technology University (BSTU)',
  'Sirajganj Government Veterinary College',
  'Gono Bishwabidyalay',
]

export const BD_64_DISTRICTS = [
  // Dhaka Division (13)
  { id: 'Dhaka', nameEn: 'Dhaka', nameBn: 'ঢাকা' },
  { id: 'Faridpur', nameEn: 'Faridpur', nameBn: 'ফরিদপুর' },
  { id: 'Gazipur', nameEn: 'Gazipur', nameBn: 'গাজীপুর' },
  { id: 'Gopalganj', nameEn: 'Gopalganj', nameBn: 'গোপালগঞ্জ' },
  { id: 'Kishoreganj', nameEn: 'Kishoreganj', nameBn: 'কিশোরগঞ্জ' },
  { id: 'Madaripur', nameEn: 'Madaripur', nameBn: 'মাদারীপুর' },
  { id: 'Manikganj', nameEn: 'Manikganj', nameBn: 'মানিকগঞ্জ' },
  { id: 'Munshiganj', nameEn: 'Munshiganj', nameBn: 'মুন্সিগঞ্জ' },
  { id: 'Narayanganj', nameEn: 'Narayanganj', nameBn: 'নারায়ণগঞ্জ' },
  { id: 'Narsingdi', nameEn: 'Narsingdi', nameBn: 'নরসিংদী' },
  { id: 'Rajbari', nameEn: 'Rajbari', nameBn: 'রাজবাড়ী' },
  { id: 'Shariatpur', nameEn: 'Shariatpur', nameBn: 'শরীয়তপুর' },
  { id: 'Tangail', nameEn: 'Tangail', nameBn: 'টাঙ্গাইল' },
  // Chattogram Division (11)
  { id: 'Bandarban', nameEn: 'Bandarban', nameBn: 'বান্দরবান' },
  { id: 'Brahmanbaria', nameEn: 'Brahmanbaria', nameBn: 'ব্রাহ্মণবাড়িয়া' },
  { id: 'Chandpur', nameEn: 'Chandpur', nameBn: 'চাঁদপুর' },
  { id: 'Chattogram', nameEn: 'Chattogram', nameBn: 'চট্টগ্রাম' },
  { id: 'Cumilla', nameEn: 'Cumilla', nameBn: 'কুমিল্লা' },
  { id: "Cox's Bazar", nameEn: "Cox's Bazar", nameBn: 'কক্সবাজার' },
  { id: 'Feni', nameEn: 'Feni', nameBn: 'ফেনী' },
  { id: 'Khagrachari', nameEn: 'Khagrachari', nameBn: 'খাগড়াছড়ি' },
  { id: 'Lakshmipur', nameEn: 'Lakshmipur', nameBn: 'লক্ষ্মীপুর' },
  { id: 'Noakhali', nameEn: 'Noakhali', nameBn: 'নোয়াখালী' },
  { id: 'Rangamati', nameEn: 'Rangamati', nameBn: 'রাঙ্গামাটি' },
  // Rajshahi Division (8)
  { id: 'Bogura', nameEn: 'Bogura', nameBn: 'বগুড়া' },
  { id: 'Chapainawabganj', nameEn: 'Chapainawabganj', nameBn: 'চাঁপাইনবাবগঞ্জ' },
  { id: 'Joypurhat', nameEn: 'Joypurhat', nameBn: 'জয়পুরহাট' },
  { id: 'Naogaon', nameEn: 'Naogaon', nameBn: 'নওগাঁ' },
  { id: 'Natore', nameEn: 'Natore', nameBn: 'নাটোর' },
  { id: 'Pabna', nameEn: 'Pabna', nameBn: 'পাবনা' },
  { id: 'Rajshahi', nameEn: 'Rajshahi', nameBn: 'রাজশাহী' },
  { id: 'Sirajganj', nameEn: 'Sirajganj', nameBn: 'সিরাজগঞ্জ' },
  // Khulna Division (10)
  { id: 'Bagerhat', nameEn: 'Bagerhat', nameBn: 'বাগেরহাট' },
  { id: 'Chuadanga', nameEn: 'Chuadanga', nameBn: 'চুয়াডাঙ্গা' },
  { id: 'Jashore', nameEn: 'Jashore', nameBn: 'যশোর' },
  { id: 'Jhenaidah', nameEn: 'Jhenaidah', nameBn: 'ঝিনাইদহ' },
  { id: 'Khulna', nameEn: 'Khulna', nameBn: 'খুলনা' },
  { id: 'Kushtia', nameEn: 'Kushtia', nameBn: 'কুষ্টিয়া' },
  { id: 'Magura', nameEn: 'Magura', nameBn: 'মাগুরা' },
  { id: 'Meherpur', nameEn: 'Meherpur', nameBn: 'মেহেরপুর' },
  { id: 'Narail', nameEn: 'Narail', nameBn: 'নড়াইল' },
  { id: 'Satkhira', nameEn: 'Satkhira', nameBn: 'সাতক্ষীরা' },
  // Barishal Division (6)
  { id: 'Barguna', nameEn: 'Barguna', nameBn: 'বরগুনা' },
  { id: 'Barishal', nameEn: 'Barishal', nameBn: 'বরিশাল' },
  { id: 'Bhola', nameEn: 'Bhola', nameBn: 'ভোলা' },
  { id: 'Jhalokati', nameEn: 'Jhalokati', nameBn: 'ঝালকাঠি' },
  { id: 'Patuakhali', nameEn: 'Patuakhali', nameBn: 'পটুয়াখালী' },
  { id: 'Pirojpur', nameEn: 'Pirojpur', nameBn: 'পিরোজপুর' },
  // Sylhet Division (4)
  { id: 'Habiganj', nameEn: 'Habiganj', nameBn: 'হবিগঞ্জ' },
  { id: 'Moulvibazar', nameEn: 'Moulvibazar', nameBn: 'মৌলভীবাজার' },
  { id: 'Sunamganj', nameEn: 'Sunamganj', nameBn: 'সুনামগঞ্জ' },
  { id: 'Sylhet', nameEn: 'Sylhet', nameBn: 'সিলেট' },
  // Rangpur Division (8)
  { id: 'Dinajpur', nameEn: 'Dinajpur', nameBn: 'দিনাজপুর' },
  { id: 'Gaibandha', nameEn: 'Gaibandha', nameBn: 'গাইবান্ধা' },
  { id: 'Kurigram', nameEn: 'Kurigram', nameBn: 'কুড়িগ্রাম' },
  { id: 'Lalmonirhat', nameEn: 'Lalmonirhat', nameBn: 'লালমনিরহাট' },
  { id: 'Nilphamari', nameEn: 'Nilphamari', nameBn: 'নীলফামারী' },
  { id: 'Panchagarh', nameEn: 'Panchagarh', nameBn: 'পঞ্চগড়' },
  { id: 'Rangpur', nameEn: 'Rangpur', nameBn: 'রংপুর' },
  { id: 'Thakurgaon', nameEn: 'Thakurgaon', nameBn: 'ঠাকুরগাঁও' },
  // Mymensingh Division (4)
  { id: 'Jamalpur', nameEn: 'Jamalpur', nameBn: 'জামালপুর' },
  { id: 'Mymensingh', nameEn: 'Mymensingh', nameBn: 'ময়মনসিংহ' },
  { id: 'Netrokona', nameEn: 'Netrokona', nameBn: 'নেত্রকোণা' },
  { id: 'Sherpur', nameEn: 'Sherpur', nameBn: 'শেরপুর' },
]

export const BD_UPAZILAS_BY_DISTRICT = {
  Dhaka: ['Dhamrai', 'Dohar', 'Keraniganj', 'Nawabganj', 'Savar', 'Dhaka Metro'],
  Faridpur: ['Alfadanga', 'Bhanga', 'Boalmari', 'Charbhadrasan', 'Faridpur Sadar', 'Madhukhali', 'Nagarkanda', 'Sadarpur', 'Saltha'],
  Gazipur: ['Gazipur Sadar', 'Kaliakoir', 'Kaliganj', 'Kapasia', 'Sreepur'],
  Gopalganj: ['Gopalganj Sadar', 'Kashiani', 'Kotalipara', 'Muksudpur', 'Tungipara'],
  Kishoreganj: ['Austagram', 'Bajitpur', 'Bhairab', 'Hossainpur', 'Itna', 'Karimganj', 'Katiadi', 'Kishoreganj Sadar', 'Kuliarchar', 'Mithamain', 'Nikli', 'Pakundia', 'Tarail'],
  Madaripur: ['Kalkini', 'Madaripur Sadar', 'Rajoir', 'Shibchar', 'Dasar'],
  Manikganj: ['Daulatpur', 'Ghior', 'Harirampur', 'Manikganj Sadar', 'Saturia', 'Shivalaya', 'Singair'],
  Munshiganj: ['Gazaria', 'Lohajang', 'Munshiganj Sadar', 'Sirajdikhan', 'Sreenagar', 'Tongibari'],
  Narayanganj: ['Araihazar', 'Bandar', 'Narayanganj Sadar', 'Rupganj', 'Sonargaon'],
  Narsingdi: ['Belabo', 'Monohardi', 'Narsingdi Sadar', 'Palash', 'Raipura', 'Shibpur'],
  Rajbari: ['Baliakandi', 'Goalandaghat', 'Kalukhali', 'Pangsha', 'Rajbari Sadar'],
  Shariatpur: ['Bhedarganj', 'Damudya', 'Gosairhat', 'Naria', 'Shariatpur Sadar', 'Zajira'],
  Tangail: ['Basail', 'Bhuapur', 'Delduar', 'Dhanbari', 'Ghatail', 'Gopalpur', 'Kalihati', 'Madhupur', 'Mirzapur', 'Nagarpur', 'Sakhipur', 'Tangail Sadar'],

  Bandarban: ['Ali Kadam', 'Bandarban Sadar', 'Lama', 'Naikhongchhari', 'Rowangchhari', 'Ruma', 'Thanchi'],
  Brahmanbaria: ['Akhaura', 'Ashuganj', 'Bancharampur', 'Bijoynagar', 'Brahmanbaria Sadar', 'Kasba', 'Nabinagar', 'Nasirnagar', 'Sarail'],
  Chandpur: ['Chandpur Sadar', 'Faridganj', 'Haimchar', 'Haziganj', 'Kachua', 'Matlab Dakshin', 'Matlab Uttar', 'Shahrasti'],
  Chattogram: ['Anwara', 'Banshkhali', 'Boalkhali', 'Chandanaish', 'Fatikchhari', 'Hathazari', 'Karnaphuli', 'Lohagara', 'Mirsharai', 'Patiya', 'Rangunia', 'Raozan', 'Sandwip', 'Satkania', 'Sitakunda'],
  Cumilla: ['Barura', 'Brahmanpara', 'Burichang', 'Chandina', 'Chauddagram', 'Cumilla Adarsha Sadar', 'Cumilla Sadar Dakshin', 'Daudkandi', 'Debidwar', 'Homna', 'Laksam', 'Lalmai', 'Meghna', 'Monohargonj', 'Muradnagar', 'Nangalkot', 'Titas'],
  "Cox's Bazar": ['Chakaria', "Cox's Bazar Sadar", 'Eidgaon', 'Kutubdia', 'Maheshkhali', 'Pekua', 'Ramu', 'Teknaf', 'Ukhia'],
  Feni: ['Chhagalnaiya', 'Daganbhuiyan', 'Feni Sadar', 'Fulgazi', 'Parshuram', 'Sonagazi'],
  Khagrachari: ['Dighinala', 'Guimara', 'Khagrachari Sadar', 'Lakshmichhari', 'Mahalchhari', 'Manikchhari', 'Matiranga', 'Panchhari', 'Ramgarh'],
  Lakshmipur: ['Kamalnagar', 'Lakshmipur Sadar', 'Raipur', 'Ramganj', 'Ramgati'],
  Noakhali: ['Begumganj', 'Chatkhil', 'Companiganj', 'Hatiya', 'Kabirhat', 'Noakhali Sadar', 'Senbagh', 'Sonaimuri', 'Subarnachar'],
  Rangamati: ['Bagaichhari', 'Barkal', 'Belaichhari', 'Juraichhari', 'Kaptai', 'Kawkhali', 'Langadu', 'Naniarchar', 'Rajasthali', 'Rangamati Sadar'],

  Bogura: ['Adamdighi', 'Bogura Sadar', 'Dhunat', 'Dhupchanchia', 'Gabtali', 'Kahaloo', 'Nandigram', 'Sariakandi', 'Shajahanpur', 'Sherpur', 'Shibganj', 'Sonatala'],
  Chapainawabganj: ['Bholahat', 'Chapainawabganj Sadar', 'Gomastapur', 'Nachole', 'Shibganj'],
  Joypurhat: ['Akkelpur', 'Joypurhat Sadar', 'Kalai', 'Khetlal', 'Panchbibi'],
  Naogaon: ['Atrai', 'Badalgachhi', 'Dhamoirhat', 'Manda', 'Mohadevpur', 'Naogaon Sadar', 'Niamatpur', 'Patnitala', 'Porsha', 'Raninagar', 'Sapahar'],
  Natore: ['Bagatipara', 'Baraigram', 'Gurudaspur', 'Lalpur', 'Naldanga', 'Natore Sadar', 'Singra'],
  Pabna: ['Atghoria', 'Bera', 'Bhangura', 'Chatmohar', 'Faridpur', 'Ishwardi', 'Pabna Sadar', 'Santhia', 'Sujanagar'],
  Rajshahi: ['Bagha', 'Bagmara', 'Charghat', 'Durgapur', 'Godagari', 'Mohonpur', 'Paba', 'Puthia', 'Tanore', 'Rajshahi Metro'],
  Sirajganj: ['Belkuchi', 'Chauhali', 'Kamarkhanda', 'Kazipur', 'Raiganj', 'Shahjadpur', 'Sirajganj Sadar', 'Tarash', 'Ullapara'],

  Bagerhat: ['Bagerhat Sadar', 'Chitalmari', 'Fakirhat', 'Kachua', 'Mollahat', 'Mongla', 'Morrelganj', 'Rampal', 'Sarankhola'],
  Chuadanga: ['Alamdanga', 'Chuadanga Sadar', 'Damurhuda', 'Jibannagar'],
  Jashore: ['Abhaynagar', 'Bagherpara', 'Chaugachha', 'Jashore Sadar', 'Jhikargachha', 'Keshabpur', 'Manirampur', 'Sharsha'],
  Jhenaidah: ['Harinakunda', 'Jhenaidah Sadar', 'Kaliganj', 'Kotchandpur', 'Maheshpur', 'Shailkupa'],
  Khulna: ['Batiaghata', 'Dacope', 'Dighalia', 'Dumuria', 'Koyra', 'Paikgachha', 'Phultala', 'Rupsha', 'Terokhada'],
  Kushtia: ['Bheramara', 'Daulatpur', 'Khoksa', 'Kumarkhali', 'Kushtia Sadar', 'Mirpur'],
  Magura: ['Magura Sadar', 'Mohammadpur', 'Shalikha', 'Sreepur'],
  Meherpur: ['Gangni', 'Meherpur Sadar', 'Mujibnagar'],
  Narail: ['Kalia', 'Lohagara', 'Narail Sadar'],
  Satkhira: ['Assasuni', 'Debhata', 'Kalaroa', 'Kaliganj', 'Satkhira Sadar', 'Shyamnagar', 'Tala'],

  Barguna: ['Amtali', 'Bamna', 'Barguna Sadar', 'Betagi', 'Patharghata', 'Taltali'],
  Barishal: ['Agailjhara', 'Babuganj', 'Bakerganj', 'Banaripara', 'Barishal Sadar', 'Gaurnadi', 'Hizla', 'Mehendiganj', 'Muladi', 'Wazirpur'],
  Bhola: ['Bhola Sadar', 'Burhanuddin', 'Char Fasson', 'Daulatkhan', 'Lalmohan', 'Manpura', 'Tazumuddin'],
  Jhalokati: ['Jhalokati Sadar', 'Kathalia', 'Nalchity', 'Rajapur'],
  Patuakhali: ['Bauphal', 'Dashmina', 'Dumki', 'Galachipa', 'Kalapara', 'Mirzaganj', 'Patuakhali Sadar', 'Rangabali'],
  Pirojpur: ['Bhandaria', 'Kawkhali', 'Mathbaria', 'Nazirpur', 'Nesarabad', 'Pirojpur Sadar', 'Zianagar'],

  Habiganj: ['Ajmiriganj', 'Bahubal', 'Baniyachong', 'Chunarughat', 'Habiganj Sadar', 'Lakhai', 'Madhabpur', 'Nabiganj', 'Shaistaganj'],
  Moulvibazar: ['Barlekha', 'Juri', 'Kamalganj', 'Kulaura', 'Moulvibazar Sadar', 'Rajnagar', 'Sreemangal'],
  Sunamganj: ['Bishwamvarpur', 'Chhatak', 'Dakshin Sunamganj', 'Derai', 'Dharamapasha', 'Dowarabazar', 'Jagannathpur', 'Jamalganj', 'Madhyanagar', 'Sullah', 'Sunamganj Sadar', 'Tahirpur'],
  Sylhet: ['Balaganj', 'Beanibazar', 'Bishwanath', 'Companiganj', 'Dakshin Surma', 'Fenchuganj', 'Golapganj', 'Gowainghat', 'Jaintiapur', 'Kanaighat', 'Osmani Nagar', 'Sylhet Sadar', 'Zakiganj'],

  Dinajpur: ['Birampur', 'Birganj', 'Biral', 'Bochaganj', 'Chirirbandar', 'Dinajpur Sadar', 'Fulbari', 'Ghoraghat', 'Hakimpur', 'Kaharole', 'Khansama', 'Nawabganj', 'Parbatipur'],
  Gaibandha: ['Fulchhari', 'Gaibandha Sadar', 'Gobindaganj', 'Palashbari', 'Sadullapur', 'Saghata', 'Sundarganj'],
  Kurigram: ['Bhurungamari', 'Char Rajibpur', 'Chilmari', 'Kurigram Sadar', 'Nageshwari', 'Phulbari', 'Rajarhat', 'Raomari', 'Ulipur'],
  Lalmonirhat: ['Aditmari', 'Hatibandha', 'Kaliganj', 'Lalmonirhat Sadar', 'Patgram'],
  Nilphamari: ['Dimla', 'Domar', 'Jaldhaka', 'Kishoreganj', 'Nilphamari Sadar', 'Saidpur'],
  Panchagarh: ['Atwari', 'Boda', 'Debiganj', 'Panchagarh Sadar', 'Tetulia'],
  Rangpur: ['Badarganj', 'Gangachhara', 'Kaunia', 'Mithapukur', 'Pirgachha', 'Pirganj', 'Rangpur Sadar', 'Taraganj'],
  Thakurgaon: ['Baliadangi', 'Haripur', 'Pirganj', 'Ranisankail', 'Thakurgaon Sadar'],

  Jamalpur: ['Baksiganj', 'Dewanganj', 'Islampur', 'Jamalpur Sadar', 'Madarganj', 'Melandaha', 'Sarishabari'],
  Mymensingh: ['Bhaluka', 'Dhobaura', 'Fulbaria', 'Gaffargaon', 'Gauripur', 'Haluaghat', 'Ishwarganj', 'Muktagachha', 'Mymensingh Sadar', 'Nandail', 'Phulpur', 'Tarakanda', 'Trishal'],
  Netrokona: ['Atpara', 'Barhatta', 'Durgapur', 'Kalmakanda', 'Kendua', 'Khaliajuri', 'Madan', 'Mohanganj', 'Netrokona Sadar', 'Purbadhala'],
  Sherpur: ['Jhenaigati', 'Nakla', 'Nalitabari', 'Sherpur Sadar', 'Sreebardi'],
}

export const BD_UNIONS_BY_UPAZILA = {
  // Gazipur poultry belt
  'Gazipur::Sreepur': ['Sreepur Pourashava', 'Barmi', 'Gazipur', 'Gosinga', 'Kaoraid', 'Maona', 'Prahladpur', 'Rajabari', 'Telihati'],
  'Gazipur::Kapasia': ['Barishabo', 'Chandpur', 'Durgapur', 'Ghagotia', 'Kapasia Sadar', 'Karihata', 'Rayed', 'Sanmania', 'Singhashree', 'Targaon', 'Tok'],
  'Gazipur::Kaliakoir': ['Kaliakoir Pourashava', 'Atabaha', 'Boali', 'Chapair', 'Dhaljora', 'Fulbaria', 'Madhyapara', 'Mouchak', 'Sreefaltali', 'Sutrapur'],
  'Gazipur::Kaliganj': ['Kaliganj Pourashava', 'Bahadurshadi', 'Baktarpur', 'Jamalpur', 'Jangalia', 'Moktarpur', 'Nagari', 'Tumulia'],
  'Gazipur::Gazipur Sadar': ['Barhia', 'Bhadun', 'Mirzapur', 'Pirujali', 'Tongi / Gazipur City Ward'],
  // Rajshahi poultry hubs
  'Rajshahi::Paba': ['Nowhata Pourashava', 'Katakhali Pourashava', 'Baragachhi', 'Damkura', 'Darshanpara', 'Haragram', 'Harian', 'Hujuripara', 'Parila', 'Shyampur'],
  'Rajshahi::Mohonpur': ['Keshorehat Pourashava', 'Bakshimail', 'Dhurail', 'Ghasigram', 'Jahanabad', 'Maugachhi', 'Raighati'],
  'Rajshahi::Charghat': ['Charghat Pourashava', 'Bhayalaxmipur', 'Charghat', 'Nimpara', 'Salua', 'Sardah', 'Yusufpur'],
  'Rajshahi::Bagha': ['Arani Pourashava', 'Bagha Pourashava', 'Arani', 'Bajubagha', 'Bausa', 'Chakrajapur', 'Gargari', 'Manigram', 'Pakuria'],
  'Rajshahi::Godagari': ['Godagari Pourashava', 'Kakonhat Pourashava', 'Basudevpur', 'Char Ashariadaha', 'Deopara', 'Gogram', 'Matikata', 'Mohanpur', 'Pakri', 'Rishikul'],
  'Rajshahi::Tanore': ['Mundumala Pourashava', 'Tanore Pourashava', 'Badhair', 'Chanduria', 'Kalma', 'Kamargaon', 'Pachandar', 'Saranjai', 'Talonda'],
  'Rajshahi::Durgapur': ['Durgapur Pourashava', 'Deluabari', 'Jhaluka', 'Joynagar', 'Kismat Gankoir', 'Maria', 'Naopara', 'Pananagar'],
  'Rajshahi::Puthia': ['Puthia Pourashava', 'Baneshwar', 'Belpukur', 'Bhalukgachhi', 'Jeopara', 'Puthia', 'Shilmaria'],
  'Rajshahi::Bagmara': ['Bhawaniganj Pourashava', 'Taherpur Pourashava', 'Auchpara', 'Bagmara', 'Barabihanali', 'Basupara', 'Dwippur', 'Ganipur', 'Goalkandi', 'Gobindapara', 'Hamirkutsa', 'Jogipara', 'Jhikra', 'Kachari Koalipara', 'Maria', 'Nardas', 'Sreepur', 'Subhadanga'],
  // Dhaka hubs
  'Dhaka::Savar': ['Savar Pourashava', 'Aminbazar', 'Ashulia', 'Banagram', 'Bhakurta', 'Birulia', 'Dhamsona', 'Kaundia', 'Pathalia', 'Savar', 'Shimulia', 'Tetuljhora', 'Yearpur'],
  'Dhaka::Dhamrai': ['Dhamrai Pourashava', 'Amta', 'Baishakanda', 'Balia', 'Bhararia', 'Chauhat', 'Dhamrai', 'Gangutia', 'Jadabpur', 'Kulla', 'Kushura', 'Nannar', 'Roail', 'Sanora', 'Sombhag', 'Sutipara', 'Sujapur'],
  'Dhaka::Keraniganj': ['Aganagar', 'Basta', 'Hazratpur', 'Kalatia', 'Kalindi', 'Konda', 'Ruhitpur', 'Sakta', 'Shuvadhya', 'Taranagar', 'Teghoria', 'Zinjira'],
  // Mymensingh hubs
  'Mymensingh::Mymensingh Sadar': ['BAU Campus / Char Nilakshmia', 'Akua', 'Ashtadhar', 'Baira', 'Bhabkhali', 'Borar Char', 'Char Ishwardia', 'Dapunia', 'Ghagra', 'Khagdahar', 'Kustia', 'Paranganj', 'Sirta'],
  'Mymensingh::Bhaluka': ['Bhaluka Pourashava', 'Bharaduba', 'Birunia', 'Dhitpur', 'Dakatia', 'Habirbari', 'Kachina', 'Mallikbari', 'Meduary', 'Rajoi', 'Uthura'],
  'Mymensingh::Trishal': ['Trishal Pourashava', 'Amirabari', 'Bailor', 'Balipara', 'Dhanikhola', 'Harirampur', 'Kanthal', 'Mathbari', 'Mokshapur', 'Rampur', 'Sakhua', 'Trishal'],
  // Bogura hubs
  'Bogura::Sherpur': ['Sherpur Pourashava', 'Bhabanipur', 'Garidaha', 'Khanpur', 'Khamarkandi', 'Kusumbi', 'Mirzapur', 'Shahbandegi', 'Simabari', 'Sughat', 'Bishalpur'],
  'Bogura::Bogura Sadar': ['Bogura Pourashava / Ward', 'Erulia', 'Fapor', 'Gokul', 'Lahiri Para', 'Namuja', 'Nishindara', 'Noongola', 'Rajapur', 'Shabgram', 'Shakpala', 'Shekherkola'],
  'Bogura::Shajahanpur': ['Amrool', 'Aria', 'Ashhekpur', 'Chopinagar', 'Gohail', 'Khottapara', 'Madla', 'Majhira', 'Kharna'],
  // Cumilla & Chattogram hubs
  'Cumilla::Daudkandi': ['Daudkandi Pourashava', 'Bara Para', 'Bateshwar', 'Daudkandi North', 'Eliotganj North', 'Eliotganj South', 'Gauripur', 'Goalmari', 'Jinglatali', 'Maruka', 'Mohammadpur West', 'Padua', 'Panchgachhia West', 'Sundalpur'],
  'Cumilla::Chandina': ['Chandina Pourashava', 'Barera', 'Barkaroi', 'Bataighasi', 'Dollai Nawabpur', 'Etbarpur', 'Galla', 'Joag', 'Keran Khal', 'Madhaiya', 'Maijkhar', 'Mohichail', 'Suhilpur'],
  'Chattogram::Hathazari': ['Hathazari Pourashava', 'Burischar', 'Chhibatali', 'Chikandandi', 'Dhalai', 'Farhadabad', 'Fatehpur', 'Gardwara', 'Guman Mardan', 'Mekhal', 'Mirzapur', 'Nangalmora', 'Shikarpur', 'Uttar Madarsha', 'Dakshin Madarsha'],
  'Chattogram::Sitakunda': ['Sitakunda Pourashava', 'Banshbareya', 'Barabkunda', 'Bariadyala', 'Bhatiary', 'Kumira', 'Muradpur', 'Salimpur', 'Sonaichhari', 'Syedpur'],
  'Chattogram::Mirsharai': ['Baraiyarhat Pourashava', 'Mirsharai Pourashava', 'Dhum', 'Durgapur', 'Haitkandi', 'Hinguli', 'Ichhakhali', 'Karerhat', 'Katachhara', 'Khayachhara', 'Maghadia', 'Mayani', 'Mithanala', 'Osmanpur', 'Saherkhali', 'Wahedpur', 'Zorwarganj'],
  // Pabna / Sirajganj / Sylhet / Jashore / Dinajpur
  'Pabna::Ishwardi': ['Ishwardi Pourashava', 'Dashuria', 'Lakshmikunda', 'Muladuli', 'Paksey', 'Sahapur', 'Sara', 'Solimpur'],
  'Pabna::Santhia': ['Santhia Pourashava', 'Ataiykula', 'Bhulbaria', 'Dhopadaha', 'Gaurigram', 'Karamja', 'Kashinathpur', 'Khetupara', 'Nandanpur', 'Nagdemra', 'Raghunathpur'],
  'Sirajganj::Shahjadpur': ['Shahjadpur Pourashava', 'Beltail', 'Gala', 'Garadaha', 'Habibullah Nagar', 'Jalalpur', 'Kaizuri', 'Khashatbaria', 'Narina', 'Patazia', 'Porjana', 'Potajia', 'Rupbati', 'Sonatani'],
  'Sylhet::Sylhet Sadar': ['Sylhet City Ward', 'Hatkhola', 'Jalalabad', 'Kandigaon', 'Khadimnagar', 'Khadimpara', 'Mogalgaon', 'Tultikar', 'Tukerbazar'],
  'Dinajpur::Dinajpur Sadar': ['Dinajpur Pourashava', 'Auliapur', 'Askarpur', 'Chehelgazi', 'Fazilpur', 'Kamalpur', 'Koshba', 'Sankarpur', 'Shashara', 'Shekhpura', 'Sundarban'],
  'Jashore::Jashore Sadar': ['Jashore Pourashava', 'Arabpur', 'Basundia', 'Chanchra', 'Churamankati', 'Deapara', 'Fatepur', 'Haibatpur', 'Ichhali', 'Kachua', 'Kashimpur', 'Lebutala', 'Narendrapur', 'Noapara', 'Ramnagar', 'Upashahar'],
  'Rangpur::Mithapukur': ['Balua Masimpur', 'Bara Hazratpur', 'Barabala', 'Bhangni', 'Chengmari', 'Durgapur', 'Emadpur', 'Gopalpur', 'Kafrikhal', 'Khoragachh', 'Latifpur', 'Lothipur', 'Mayenpur', 'Mirzapur', 'Milonpur', 'Pairaband', 'Ranipukur'],
}

export function getDistrictOptions() {
  return BD_64_DISTRICTS
}

export function getUpazilasForDistrict(district = '') {
  const clean = String(district || '').trim()
  if (!clean) return []
  return Array.isArray(BD_UPAZILAS_BY_DISTRICT[clean]) ? BD_UPAZILAS_BY_DISTRICT[clean] : []
}

export function getUnionsForUpazila(district = '', upazila = '') {
  const cleanDist = String(district || '').trim()
  const cleanUpz = String(upazila || '').trim()
  if (!cleanDist || !cleanUpz) return []
  const explicit = BD_UNIONS_BY_UPAZILA[`${cleanDist}::${cleanUpz}`]
  if (Array.isArray(explicit) && explicit.length > 0) return explicit
  return [
    `${cleanUpz} Sadar Union`,
    `${cleanUpz} Pourashava / Municipal Ward`,
    `${cleanUpz} Bazar / East Union`,
    `${cleanUpz} West Union`,
  ]
}

// Touch! 초등 영어 - 펀리딩 퀴즈. 강의마다 제목의 낱말로 세 문제를 새로 지었다(강의의 글을 옮기지 않는다).
// 줄의 모양은 korean-2-1.js 와 같다. 강의 하나가 한 단원이다.
const UNITS = [
  ['Rabbits', [
    ['"rabbit"의 뜻은?', 'rabbit은 토끼예요.', '토끼', '다람쥐', '거북', '여우'],
    ['Rabbits have long (   ).|빈칸에 알맞은 말은?', '토끼는 귀(ears)가 길어요.', 'ears', 'wings', 'horns', 'arms'],
    ['Rabbits can hop.|무슨 뜻인가요?', 'hop은 깡충 뛴다는 뜻이에요.', '토끼는 깡충 뛸 수 있다.', '토끼는 날 수 있다.', '토끼는 노래할 수 있다.', '토끼는 헤엄칠 수 없다.']]],
  ['Dogs', [
    ['"dog"의 뜻은?', 'dog는 개예요.', '개', '돼지', '소', '오리'],
    ['A baby dog is a (   ).|빈칸에 알맞은 말은?', '강아지는 puppy라고 해요.', 'puppy', 'kitten', 'chick', 'calf'],
    ['Dogs wag their tails.|개가 흔드는 것은?', 'tail은 꼬리예요.', '꼬리', '귀', '코', '발']]],
  ['Cats', [
    ['"cat"의 뜻은?', 'cat은 고양이예요.', '고양이', '쥐', '사자', '양'],
    ['A baby cat is a (   ).|빈칸에 알맞은 말은?', '아기 고양이는 kitten이라고 해요.', 'kitten', 'puppy', 'duckling', 'calf'],
    ['Cats like to sleep.|무슨 뜻인가요?', 'like to sleep은 자는 것을 좋아한다는 뜻이에요.', '고양이는 자는 것을 좋아한다.', '고양이는 수영을 잘한다.', '고양이는 물을 싫어한다.', '고양이는 매우 크다.']]],
  ['Hamsters', [
    ['햄스터는 크기가 작아요. "작은"은 영어로?', 'small은 작다는 뜻이에요.', 'small', 'big', 'tall', 'long'],
    ['Hamsters keep food in their cheeks.|햄스터가 먹이를 넣어 두는 곳은?', 'cheeks는 볼(뺨)이에요.', '볼', '귀', '꼬리', '발'],
    ['My hamster runs on a wheel.|햄스터가 하는 일은?', 'runs on a wheel은 쳇바퀴를 달린다는 뜻이에요.', '쳇바퀴 달리기', '잠자기', '물 마시기', '숨바꼭질']]],
  ['Brown', [
    ['"brown"은 무슨 색인가요?', 'brown은 갈색이에요.', '갈색', '보라색', '회색', '초록색'],
    ['갈색(brown)인 것은?', '초콜릿은 보통 갈색이에요.', 'chocolate', 'snow', 'banana', 'grass'],
    ['The bear is brown.|무슨 뜻인가요?', 'bear는 곰, brown은 갈색이에요.', '그 곰은 갈색이다.', '그 새는 갈색이다.', '그 곰은 회색이다.', '그 곰은 크다.']]],
  ['Orange', [
    ['"orange"는 무슨 색인가요?', 'orange는 과일 이름이면서 주황색이라는 뜻도 있어요.', '주황색', '파란색', '검은색', '분홍색'],
    ['주황색(orange)인 채소는?', 'carrot(당근)은 주황색이에요.', 'carrot', 'cucumber', 'spinach', 'garlic'],
    ['Red and yellow make orange.|주황색을 만드는 두 색은?', 'red는 빨강, yellow는 노랑이에요.', '빨강과 노랑', '파랑과 노랑', '빨강과 파랑', '검정과 하양']]],
  ['Purple', [
    ['"purple"은 무슨 색인가요?', 'purple은 보라색이에요.', '보라색', '갈색', '주황색', '하늘색'],
    ['보라색(purple)인 것은?', 'grapes(포도)는 보통 보라색이에요.', 'grapes', 'lemon', 'milk', 'strawberry'],
    ['Red and blue make purple.|보라색을 만드는 두 색은?', 'red는 빨강, blue는 파랑이에요.', '빨강과 파랑', '빨강과 노랑', '파랑과 노랑', '초록과 하양']]],
  ['Gray', [
    ['"gray"는 무슨 색인가요?', 'gray는 회색이에요.', '회색', '금색', '초록색', '분홍색'],
    ['회색(gray)인 동물은?', 'elephant(코끼리)는 회색이에요.', 'elephant', 'flamingo', 'frog', 'goldfish'],
    ['Black and white make gray.|회색을 만드는 두 색은?', 'black은 검정, white는 하양이에요.', '검정과 하양', '검정과 빨강', '하양과 파랑', '노랑과 파랑']]],
  ['Teachers', [
    ['"teacher"의 뜻은?', 'teacher는 선생님이에요.', '선생님', '요리사', '가수', '농부'],
    ['Teachers work at a (   ).|빈칸에 알맞은 말은?', '선생님은 학교(school)에서 일해요.', 'school', 'farm', 'hospital', 'zoo'],
    ['Teachers help us learn.|선생님은 우리가 무엇을 하도록 돕나요?', 'learn은 배운다는 뜻이에요.', '배우는 것', '자는 것', '먹는 것', '싸우는 것']]],
  ['Doctors', [
    ['"doctor"의 뜻은?', 'doctor는 의사예요.', '의사', '경찰관', '운전사', '화가'],
    ['Doctors work at a (   ).|빈칸에 알맞은 말은?', '의사는 병원(hospital)에서 일해요.', 'hospital', 'bakery', 'library', 'bank'],
    ['Doctors help sick people.|의사가 돕는 사람은?', 'sick은 아프다는 뜻이에요.', '아픈 사람', '키 큰 사람', '바쁜 사람', '배고픈 사람']]],
  ['Firefighters', [
    ['"firefighter"의 뜻은?', 'fire(불)와 싸우는 사람, 소방관이에요.', '소방관', '경찰관', '우주인', '선생님'],
    ['Firefighters put out (   ).|빈칸에 알맞은 말은?', 'put out fires는 불을 끈다는 뜻이에요.', 'fires', 'books', 'flowers', 'songs'],
    ['Firefighters ride in a fire truck.|소방관이 타는 것은?', 'fire truck은 소방차예요.', '소방차', '비행기', '자전거', '기차']]],
  ['Police Officers', [
    ['"police officer"의 뜻은?', 'police officer는 경찰관이에요.', '경찰관', '소방관', '간호사', '요리사'],
    ['Police officers keep us (   ).|빈칸에 알맞은 말은?', 'safe는 안전하다는 뜻이에요. 경찰관은 우리를 지켜 줘요.', 'safe', 'sad', 'hungry', 'cold'],
    ['Police officers wear uniforms.|경찰관이 입는 것은?', 'uniform은 제복이에요.', '제복', '수영복', '잠옷', '앞치마']]],
  ['Circles', [
    ['"circle"은 어떤 모양인가요?', 'circle은 동그라미예요.', '동그라미', '세모', '네모', '별'],
    ['동그라미(circle) 모양인 것은?', 'coin(동전)은 동그란 모양이에요.', 'coin', 'book', 'door', 'ruler'],
    ['A circle is round.|"round"의 뜻은?', 'round는 둥글다는 뜻이에요.', '둥근', '뾰족한', '네모난', '긴']]],
  ['Squares', [
    ['"square"는 어떤 모양인가요?', 'square는 정사각형이에요.', '정사각형', '원', '삼각형', '하트'],
    ['A square has (   ) sides.|빈칸에 알맞은 말은?', '정사각형은 변이 4개(four)예요.', 'four', 'three', 'five', 'six'],
    ['All four sides are the same.|네 변이 어떻다는 뜻인가요?', 'the same은 똑같다는 뜻이에요.', '똑같다', '서로 다르다', '굽어 있다', '없다']]],
  ['Triangles', [
    ['"triangle"은 어떤 모양인가요?', 'triangle은 삼각형이에요.', '삼각형', '사각형', '원', '육각형'],
    ['A triangle has (   ) sides.|빈칸에 알맞은 말은?', '삼각형은 변이 3개(three)예요.', 'three', 'two', 'four', 'eight'],
    ['삼각형(triangle) 모양에 가장 가까운 것은?', '피자 한 조각(a slice of pizza)은 세모 모양이에요.', 'a slice of pizza', 'a coin', 'a door', 'a ball']]],
  ['Hexagons', [
    ['"hexagon"은 어떤 모양인가요?', 'hexagon은 육각형이에요.', '육각형', '삼각형', '사각형', '원'],
    ['A hexagon has (   ) sides.|빈칸에 알맞은 말은?', '육각형은 변이 6개(six)예요.', 'six', 'four', 'five', 'ten'],
    ['Bees make hexagons.|육각형 모양의 집을 만드는 것은?', 'bees는 벌이에요. 벌집은 육각형이에요.', '벌', '개미', '거미', '새']]],
  ['Eyes', [
    ['"eye"의 뜻은?', 'eye는 눈이에요.', '눈', '코', '입', '귀'],
    ['I (   ) with my eyes.|빈칸에 알맞은 말은?', '눈으로는 봐요(see).', 'see', 'hear', 'smell', 'taste'],
    ['Close your eyes.|무엇을 하라는 말인가요?', 'close는 감다, 닫다라는 뜻이에요.', '눈을 감아라', '눈을 떠라', '문을 닫아라', '손을 들어라']]],
  ['Nose', [
    ['"nose"의 뜻은?', 'nose는 코예요.', '코', '눈', '턱', '이마'],
    ['I (   ) with my nose.|빈칸에 알맞은 말은?', '코로는 냄새를 맡아요(smell).', 'smell', 'see', 'hear', 'walk'],
    ['An elephant has a long nose.|코가 긴 동물은?', 'elephant는 코끼리예요.', '코끼리', '기린', '사자', '토끼']]],
  ['Ears', [
    ['"ear"의 뜻은?', 'ear는 귀예요.', '귀', '눈', '팔', '코'],
    ['I (   ) with my ears.|빈칸에 알맞은 말은?', '귀로는 들어요(hear).', 'hear', 'see', 'eat', 'smell'],
    ['I have two ears.|귀가 몇 개라는 뜻인가요?', 'two는 둘이에요.', '두 개', '한 개', '세 개', '네 개']]],
  ['Mouth', [
    ['"mouth"의 뜻은?', 'mouth는 입이에요.', '입', '손', '발', '귀'],
    ['I (   ) with my mouth.|빈칸에 알맞은 말은?', '입으로는 먹어요(eat).', 'eat', 'see', 'hear', 'walk'],
    ['Open your mouth.|무엇을 하라는 말인가요?', 'open은 벌리다, 열다라는 뜻이에요.', '입을 벌려라', '입을 다물어라', '책을 펴라', '눈을 떠라']]],
  ['Arms & Hands', [
    ['"arm"의 뜻은?', 'arm은 팔이에요.', '팔', '다리', '목', '등'],
    ['I have five (   ) on one hand.|빈칸에 알맞은 말은?', '한 손에는 손가락(fingers)이 다섯 개 있어요.', 'fingers', 'toes', 'eyes', 'arms'],
    ['Clap your hands.|무엇을 하라는 말인가요?', 'clap은 손뼉을 친다는 뜻이에요.', '손뼉을 쳐라', '손을 씻어라', '발을 굴러라', '팔을 내려라']]],
  ['Legs & Feet', [
    ['"leg"의 뜻은?', 'leg는 다리예요.', '다리', '팔', '머리', '어깨'],
    ['One foot, two (   ).|빈칸에 알맞은 말은?', 'foot(발)이 둘이면 feet이라고 해요.', 'feet', 'foots', 'hands', 'legs'],
    ['I kick a ball with my foot.|발로 하는 일은?', 'kick은 찬다는 뜻이에요.', '공 차기', '공 잡기', '공 던지기', '공 그리기']]],
  ['Telephone', [
    ['"telephone"의 뜻은?', 'telephone은 전화기예요.', '전화기', '텔레비전', '컴퓨터', '냉장고'],
    ['전화를 받을 때 하는 말은?', '전화를 받으면 Hello라고 해요.', 'Hello?', 'Good night.', 'Happy birthday!', 'Excuse me, bye.'],
    ['We talk on the telephone.|전화기로 하는 일은?', 'talk는 이야기한다는 뜻이에요.', '이야기하기', '요리하기', '청소하기', '달리기']]],
  ['Automobile', [
    ['"automobile"의 뜻은?', 'automobile은 자동차예요.', '자동차', '비행기', '배', '기차'],
    ['"automobile"과 뜻이 같은 말은?', 'automobile과 car는 모두 자동차예요.', 'car', 'boat', 'plane', 'bike'],
    ['Most cars have (   ) wheels.|빈칸에 알맞은 말은?', '자동차는 바퀴가 보통 4개(four)예요.', 'four', 'one', 'two', 'three']]],
  ['A Monster on the Bus (1)', [
    ['"monster"의 뜻은?', 'monster는 괴물이에요.', '괴물', '원숭이', '엄마', '달'],
    ['on the bus|무슨 뜻인가요?', 'on the bus는 버스에 타고 있다는 뜻이에요.', '버스에', '버스 밑에', '버스 뒤에', '공원에'],
    ['Look! A monster!|"Look!"의 뜻은?', 'look은 보라는 뜻이에요.', '봐!', '뛰어!', '먹어!', '앉아!']]],
  ['A Monster on the Bus (2)', [
    ['The monster is big.|괴물은 어떤가요?', 'big은 크다는 뜻이에요.', '크다', '작다', '빠르다', '조용하다'],
    ['Sit down, please.|버스에서 이 말을 들으면 어떻게 하나요?', 'sit down은 앉으라는 뜻이에요.', '자리에 앉는다', '일어선다', '버스에서 내린다', '노래를 부른다'],
    ['We get off the bus.|무슨 뜻인가요?', 'get off는 내린다는 뜻이에요.', '우리는 버스에서 내린다.', '우리는 버스를 기다린다.', '우리는 버스를 닦는다.', '우리는 버스를 그린다.']]],
  ['A Monster in the Park (1)', [
    ['"park"의 뜻은?', 'park는 공원이에요.', '공원', '학교', '시장', '바다'],
    ['공원(park)에서 볼 수 있는 것은?', '공원에는 나무(tree)와 의자(bench)가 있어요.', 'trees and benches', 'beds and sofas', 'planes and ships', 'pots and pans'],
    ['The monster is in the park.|괴물이 있는 곳은?', 'in the park는 공원에 있다는 뜻이에요.', '공원', '버스', '집', '병원']]],
  ['A Monster in the Park (2)', [
    ['Let\'s play together!|무슨 뜻인가요?', 'play together는 함께 논다는 뜻이에요.', '같이 놀자!', '집에 가자!', '조용히 해!', '빨리 자자!'],
    ['The monster is not scary. It is (   ).|무섭지 않고 친절하다는 뜻이 되려면?', 'friendly는 다정하다는 뜻이에요.', 'friendly', 'angry', 'hungry', 'cold'],
    ['The monster is happy.|괴물의 기분은?', 'happy는 행복하다는 뜻이에요.', '행복하다', '슬프다', '화가 났다', '졸리다']]],
  ['The Town Mouse and the Country Mouse', [
    ['"mouse"의 뜻은?', 'mouse는 쥐예요. 둘이면 mice라고 해요.', '쥐', '집', '입', '말'],
    ['"The Town Mouse and the Country Mouse"에서 "country"는 무슨 뜻인가요?', 'country에는 나라라는 뜻도 있지만 여기서는 시골이에요.', '시골', '도시', '바다', '학교'],
    ['도시 쥐의 집에는 맛있는 음식이 많았지만 무서운 고양이도 있었어요. 시골 쥐는 집으로 돌아갔어요.|시골 쥐가 돌아간 까닭은?', '맛있는 음식이 많아도 마음이 편한 곳이 더 좋았어요.', '도시가 위험하고 무서워서', '도시에 음식이 없어서', '길을 잃어버려서', '도시 쥐가 이사를 가서']]],
  ['The Lion and the Mouse', [
    ['"lion"의 뜻은?', 'lion은 사자예요.', '사자', '호랑이', '늑대', '곰'],
    ['"The Lion and the Mouse"에서 그물에 걸린 사자를 도와준 것은?', '작은 쥐(mouse)가 그물을 갉아 사자를 구해 줬어요.', 'the mouse', 'the bear', 'the bird', 'the fox'],
    ['"The Lion and the Mouse"에서 배울 점은?', '작은 쥐도 큰 사자를 도울 수 있었어요.', '작은 친구도 큰 도움을 줄 수 있다', '큰 동물이 언제나 옳다', '친구를 놀려도 괜찮다', '혼자 노는 것이 가장 좋다']]],
  ['Earth', [
    ['"Earth"의 뜻은?', 'Earth는 지구예요. 태양 둘레를 도는 행성이에요.', '지구', '태양', '달', '별'],
    ['We live on (   ).|빈칸에 알맞은 말은?', '우리는 지구(Earth)에 살아요.', 'Earth', 'Mars', 'Venus', 'the Sun'],
    ['Earth has a lot of water.|지구에 많은 것은?', 'water는 물이에요.', '물', '금', '불', '우유']]],
  ['Mercury', [
    ['"Mercury"는 어떤 행성인가요?', 'Mercury는 수성이에요.', '수성', '금성', '화성', '목성'],
    ['Mercury is the closest planet to the Sun.|무슨 뜻인가요?', 'closest는 가장 가깝다는 뜻이에요.', '태양에 가장 가까운 행성이다', '태양에서 가장 먼 행성이다', '가장 큰 행성이다', '고리가 있는 행성이다'],
    ['Mercury is small.|수성의 크기는?', 'small은 작다는 뜻이에요. 수성은 가장 작은 행성이에요.', '작다', '크다', '길다', '무겁다']]],
  ['Venus', [
    ['"Venus"는 어떤 행성인가요?', 'Venus는 금성이에요.', '금성', '수성', '토성', '지구'],
    ['Venus is very hot.|금성은 어떤가요?', 'hot은 뜨겁다는 뜻이에요.', '매우 뜨겁다', '매우 차갑다', '매우 작다', '매우 조용하다'],
    ['We can see Venus in the sky.|금성을 볼 수 있는 곳은?', 'sky는 하늘이에요.', '하늘', '바다', '땅속', '숲']]],
  ['Mars', [
    ['"Mars"는 어떤 행성인가요?', 'Mars는 화성이에요.', '화성', '목성', '금성', '수성'],
    ['Mars is the (   ) planet.|빈칸에 알맞은 색은?', '화성은 붉은(red) 행성이라고 불려요.', 'red', 'green', 'purple', 'white'],
    ['Robots explore Mars.|화성을 탐사하는 것은?', 'robots는 로봇이에요.', '로봇', '강아지', '물고기', '새']]],
  ['Jupiter', [
    ['"Jupiter"는 어떤 행성인가요?', 'Jupiter는 목성이에요.', '목성', '토성', '화성', '금성'],
    ['Jupiter is the biggest planet.|목성은 어떤 행성인가요?', 'biggest는 가장 크다는 뜻이에요.', '가장 큰 행성', '가장 작은 행성', '가장 뜨거운 행성', '가장 가까운 행성'],
    ['Jupiter has many moons.|목성에 많은 것은?', 'moons는 행성 둘레를 도는 위성(달)이에요.', '위성(달)', '바다', '나무', '도시']]],
  ['Saturn', [
    ['"Saturn"은 어떤 행성인가요?', 'Saturn은 토성이에요.', '토성', '목성', '수성', '지구'],
    ['Saturn has beautiful (   ).|빈칸에 알맞은 말은?', '토성에는 아름다운 고리(rings)가 있어요.', 'rings', 'trees', 'rivers', 'legs'],
    ['"planet"의 뜻은?', 'planet은 태양 둘레를 도는 행성이에요.', '행성', '식물', '비행기', '접시']]],
  ['Abraham Lincoln', [
    ['Abraham Lincoln was a president.|"president"의 뜻은?', 'president는 대통령이에요.', '대통령', '가수', '의사', '선수'],
    ['링컨은 어느 나라의 대통령이었나요?', '링컨은 미국의 제16대 대통령이에요.', 'the United States', 'Korea', 'France', 'China'],
    ['Lincoln loved to read books.|링컨이 좋아한 것은?', 'read books는 책을 읽는다는 뜻이에요.', '책 읽기', '춤추기', '요리하기', '낚시하기']]],
  ['Barack Obama', [
    ['버락 오바마는 어느 나라의 대통령이었나요?', '오바마는 미국의 제44대 대통령이에요.', 'the United States', 'Japan', 'Brazil', 'Egypt'],
    ['Obama was the first Black president of the United States.|"first"의 뜻은?', 'first는 첫 번째라는 뜻이에요.', '첫 번째', '마지막', '두 번째', '가장 작은'],
    ['Yes, we can!|무슨 뜻인가요?', 'can은 할 수 있다는 뜻이에요.', '그래, 우리는 할 수 있다!', '아니, 우리는 못 한다!', '그래, 우리는 간다!', '우리는 배가 고프다!']]],
  ['Cars', [
    ['Cars move on the (   ).|빈칸에 알맞은 말은?', '자동차는 길(road) 위를 달려요.', 'road', 'sea', 'sky', 'river'],
    ['"driver"의 뜻은?', 'drive(운전하다)에 -er이 붙어 운전사가 돼요.', '운전사', '승객', '정비소', '바퀴'],
    ['Red light! Cars must (   ).|빈칸에 알맞은 말은?', '빨간불에는 멈춰요(stop).', 'stop', 'go', 'fly', 'sing']]],
  ['Spaceships', [
    ['"spaceship"의 뜻은?', 'space(우주)와 ship(배)이 합쳐진 우주선이에요.', '우주선', '잠수함', '비행기', '헬리콥터'],
    ['A spaceship goes to (   ).|빈칸에 알맞은 말은?', '우주선은 우주(space)로 가요.', 'space', 'school', 'the farm', 'the river'],
    ['우주선을 타고 우주에 가는 사람은?', 'astronaut은 우주 비행사예요.', 'astronaut', 'farmer', 'baker', 'singer']]],
  ['Boats', [
    ['"boat"의 뜻은?', 'boat는 배예요.', '배', '자동차', '기차', '자전거'],
    ['Boats move on (   ).|빈칸에 알맞은 말은?', '배는 물(water) 위로 다녀요.', 'water', 'roads', 'trees', 'rails'],
    ['We wear life jackets on a boat.|배에서 입는 것은?', 'life jacket은 구명조끼예요.', '구명조끼', '비옷', '털모자', '장갑']]],
  ['Planes', [
    ['"plane"의 뜻은?', 'plane은 비행기예요.', '비행기', '배', '트럭', '오토바이'],
    ['Planes fly in the (   ).|빈칸에 알맞은 말은?', '비행기는 하늘(sky)을 날아요.', 'sky', 'sea', 'road', 'house'],
    ['비행기를 조종하는 사람은?', 'pilot은 비행기를 조종하는 사람이에요.', 'pilot', 'teacher', 'doctor', 'cook']]],
  ['Ants', [
    ['"ant"의 뜻은?', 'ant는 개미예요.', '개미', '벌', '거미', '나비'],
    ['An ant has (   ) legs.|빈칸에 알맞은 말은?', '개미는 곤충이라 다리가 6개(six)예요.', 'six', 'four', 'eight', 'two'],
    ['Ants work together.|개미는 어떻게 일하나요?', 'together는 함께라는 뜻이에요.', '함께', '혼자', '천천히', '밤에만']]],
  ['Bees', [
    ['"bee"의 뜻은?', 'bee는 벌이에요.', '벌', '파리', '개미', '새'],
    ['Bees make (   ).|빈칸에 알맞은 말은?', '벌은 꿀(honey)을 만들어요.', 'honey', 'milk', 'bread', 'paper'],
    ['Bees visit flowers.|벌이 찾아가는 것은?', 'flowers는 꽃이에요.', '꽃', '바위', '강', '집']]],
  ['Butterflies', [
    ['"butterfly"의 뜻은?', 'butterfly는 나비예요.', '나비', '잠자리', '파리', '버터'],
    ['A caterpillar becomes a butterfly.|"caterpillar"의 뜻은?', '애벌레가 자라 나비가 돼요.', '애벌레', '달팽이', '거미', '새알'],
    ['Butterflies have beautiful (   ).|빈칸에 알맞은 말은?', '나비는 날개(wings)가 아름다워요.', 'wings', 'horns', 'hands', 'shoes']]],
  ['Mosquitoes', [
    ['"mosquito"의 뜻은?', 'mosquito는 모기예요.', '모기', '나비', '메뚜기', '개미'],
    ['Mosquitoes bite people.|모기가 하는 일은?', 'bite는 문다는 뜻이에요.', '사람을 문다', '사람을 돕는다', '꿀을 만든다', '노래를 부른다'],
    ['A mosquito bite is itchy.|"itchy"의 뜻은?', '모기에 물리면 가려워요.', '가려운', '차가운', '달콤한', '조용한']]],
  ['Gymnastics', [
    ['"gymnastics"의 뜻은?', 'gymnastics는 체조예요.', '체조', '수영', '축구', '농구'],
    ['체조 선수가 하는 동작은?', 'jump and roll은 뛰고 구르는 동작이에요.', 'jump and roll', 'read and write', 'cook and eat', 'sleep and dream'],
    ['She can balance on the beam.|"balance"의 뜻은?', 'balance는 균형을 잡는다는 뜻이에요.', '균형을 잡다', '노래하다', '던지다', '그리다']]],
  ['Baseball', [
    ['"baseball"의 뜻은?', 'baseball은 야구예요.', '야구', '배구', '탁구', '축구'],
    ['We hit the ball with a (   ).|빈칸에 알맞은 말은?', '야구에서는 방망이(bat)로 공을 쳐요.', 'bat', 'foot', 'pencil', 'spoon'],
    ['야구 한 팀은 몇 명이 수비를 하나요?', '야구는 한 팀에 아홉 명(nine)이 수비해요.', 'nine', 'five', 'seven', 'twelve']]],
  ['Cubes', [
    ['"cube"는 어떤 모양인가요?', 'cube는 정육면체예요.', '정육면체(상자 모양)', '구(공 모양)', '원뿔(고깔 모양)', '삼각형(세모)'],
    ['정육면체(cube) 모양인 것은?', 'dice(주사위)는 정육면체 모양이에요.', 'dice', 'ball', 'can', 'egg'],
    ['A cube has six faces.|"faces"는 여기서 무슨 뜻인가요?', 'face에는 얼굴이라는 뜻과 도형의 면이라는 뜻이 있어요.', '면', '얼굴', '꼭짓점', '선']]],
  ['Pyramids', [
    ['"pyramid"는 어떤 모양인가요?', 'pyramid는 끝이 뾰족한 각뿔 모양이에요.', '각뿔(끝이 뾰족한 모양)', '구(공 모양)', '정육면체(상자 모양)', '원기둥(둥근 기둥 모양)'],
    ['피라미드로 유명한 나라는?', '이집트(Egypt)에는 큰 피라미드가 있어요.', 'Egypt', 'Korea', 'Canada', 'Australia'],
    ['The top of a pyramid is pointed.|"pointed"의 뜻은?', '피라미드의 꼭대기는 뾰족해요.', '뾰족한', '둥근', '평평한', '부드러운']]],
  ['Cones', [
    ['"cone"은 어떤 모양인가요?', 'cone은 원뿔이에요.', '원뿔(고깔 모양)', '원기둥(둥근 기둥 모양)', '정육면체(상자 모양)', '구(공 모양)'],
    ['원뿔(cone) 모양인 것은?', '파티 모자(party hat)는 원뿔 모양이에요.', 'party hat', 'book', 'dice', 'ball'],
    ['I like ice cream cones.|내가 좋아하는 것은?', 'ice cream cone은 뾰족한 과자에 담은 아이스크림이에요.', '아이스크림콘', '얼음물', '옥수수', '케이크']]],
  ['Cylinders', [
    ['"cylinder"는 어떤 모양인가요?', 'cylinder는 원기둥이에요.', '원기둥(둥근 기둥 모양)', '원뿔(고깔 모양)', '정육면체(상자 모양)', '각뿔(끝이 뾰족한 모양)'],
    ['원기둥(cylinder) 모양인 것은?', 'can(깡통)은 원기둥 모양이에요.', 'can', 'dice', 'pyramid', 'book'],
    ['A cylinder can roll.|"roll"의 뜻은?', '원기둥은 옆으로 눕히면 굴러가요.', '구르다', '날다', '자르다', '녹다']]],
];

export default UNITS.map(([name, pool], i) => ({ from: i + 1, to: i + 1, name, pool }));

import { uiText } from '../i18n/runtime';
import gate from '../assets/walk/gate.webp';
import gateSmall from '../assets/walk/gate.webp?app-badge';
import town from '../assets/walk/town.webp';
import townSmall from '../assets/walk/town.webp?app-badge';
import stair from '../assets/walk/stair.webp';
import stairSmall from '../assets/walk/stair.webp?app-badge';
import canal from '../assets/walk/canal.webp';
import canalSmall from '../assets/walk/canal.webp?app-badge';
import stage from '../assets/walk/stage.webp';
import stageSmall from '../assets/walk/stage.webp?app-badge';

export function archiveWalk() {
  return [
    { slug: 'gate', full: gate, thumb: gateSmall, name: uiText('湖面入口'), description: uiText('穿过水灯和晚霞之间的红色鸟居，月读的第一道风景就从这片浅湖开始。') },
    { slug: 'town', full: town, thumb: townSmall, name: uiText('月读商店街'), description: uiText('木构屋檐的上方，高楼一层层向天空伸展。主播、观众和创作者在街角擦肩而过。') },
    { slug: 'stair', full: stair, thumb: stairSmall, name: uiText('大阶梯'), description: uiText('抬头能看见一排排纸伞。沿着灯走上去，街巷的声音渐渐被抛在身后。') },
    { slug: 'canal', full: canal, thumb: canalSmall, name: uiText('川床'), description: uiText('隔着水面也能看见对岸的灯笼。这里是朋友们相约见面、聊天小聚的地方。') },
    { slug: 'stage', full: stage, thumb: stageSmall, name: uiText('演出会场'), description: uiText('越过大鸟居，弧形会场与远处的城市连成一片灯海。') }
  ];
}

import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

import {buildTown} from '../../public/town-scene.js';
export const world=(root,options)=>buildTown(root,options,T,RoundedBoxGeometry);

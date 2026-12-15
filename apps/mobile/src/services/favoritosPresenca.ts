import AsyncStorage from '@react-native-async-storage/async-storage';
import {criarFavoritosPresenca} from '../../../../packages/operations/enderecos/favoritos.ts';
export {favoritosDisponiveis,favoritosVazios,type FavoritosPresenca} from '../../../../packages/operations/enderecos/favoritos.ts';
export const {lerFavoritosPresenca,salvarFavoritosPresenca}=criarFavoritosPresenca(AsyncStorage);

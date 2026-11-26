import unittest
from apisul_fleet import parse_position, plate, select_position, gps_date

HEADERS = ['Placa', 'Latitude', 'Longitude', 'Últ. Pos.', 'Localização']
ROW = ['TST1A23', '-12,9622272', '-39.9267584', '24/11/2026 11:29:58', 'Local de teste']


class FleetTests(unittest.TestCase):
    def test_normalizes_plate_without_losing_zeros(self):
        self.assertEqual(plate(' tst-0123 '), 'TST0123')
        self.assertIsNone(plate('placa parcial'))

    def test_maps_headers_and_real_fix_time(self):
        value = parse_position(HEADERS[::-1], ROW[::-1], 'TST1A23')
        self.assertEqual(value['latitude'], -12.9622272)
        self.assertEqual(value['gpsPlate'], 'TST1A23')
        self.assertEqual(value['observedAt'], '2026-11-24T11:29:58-03:00')

    def test_rejects_result_from_another_plate(self):
        with self.assertRaisesRegex(ValueError, 'WRONG_PLATE'):
            parse_position(HEADERS, ROW, 'ZZZ9Z99')

    def test_rejects_invalid_coordinates_and_dates(self):
        for lat, lon in [('91', '0'), ('0', '181'), ('nan', '0'), ('0', '0'), ('', '')]:
            row = ROW.copy(); row[1:3] = [lat, lon]
            self.assertIsNone(parse_position(HEADERS, row, 'TST1A23'))
        self.assertIsNone(gps_date('01/01/1900 00:00:01'))
        self.assertIsNone(gps_date('31/02/2026 00:00:00'))

    def test_requires_complete_pagination(self):
        first = {'headers': HEADERS, 'rows': [ROW], 'pager': 'Itens 1 até 1 de 2.'}
        with self.assertRaisesRegex(ValueError, 'INCOMPLETE'):
            select_position([first], 'TST1A23')
        second = {**first, 'pager': 'Itens 2 até 2 de 2.'}
        self.assertEqual(select_position([first, second], 'TST1A23')['longitude'], -39.9267584)

    def test_does_not_pick_conflicting_equal_time_gps(self):
        other = ROW.copy(); other[1] = '-13'
        page = {'headers': HEADERS, 'rows': [ROW, other], 'pager': 'Itens 1 até 2 de 2.'}
        with self.assertRaisesRegex(ValueError, 'CONFLICT'):
            select_position([page], 'TST1A23')

    def test_not_found_is_not_a_zero_coordinate(self):
        self.assertIsNone(select_position([{'headers': HEADERS, 'rows': [], 'pager': '', 'empty': True}], 'TST1A23'))
        self.assertIsNone(select_position([{'headers': HEADERS, 'rows': [], 'pager': 'Itens 0 até 0 de 0.', 'empty': True}], 'TST1A23'))


if __name__ == '__main__':
    unittest.main()

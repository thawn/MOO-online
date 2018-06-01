<?php
/**
 * Basic database functions
 */

/**
 * @todo convert to class
 */

/**
 *
 * @var int $debug debug level. 0 means no debugging.
 */
$debug = 0;

/**
 *
 * @var string $db Name of the database. Hardcoded for now.
 */
$db = "mooo";

/**
 *
 * @var string $user Name of the database user. Hardcoded for now.
 */
$user = "mooo";

/**
 *
 * @var string $pw Password for the database user. Hardcoded for now.
 */
$pw = "mooo";

try {
	/**
	 *
	 * @var PDO $dbh Database handler object.
	 */
	$dbh = new PDO( 'mysql:host=localhost;dbname=' . $db, $user, $pw, array (
			PDO::ATTR_PERSISTENT => true
	) );
} catch ( PDOException $e ) {
	print "Error!: " . $e->getMessage() . "<br/>";
	die();
}
/**
 * Assemble a where clause from uids.
 *
 * @param array $data
 *        	array of the form: ( 'uids' => array of numbers or string containing comma separated numbers ).
 * @return string contains a where clause that filters for the given uids.
 */
function where_from_uids($data) {
	$where = '';
	if (array_key_exists( 'uids', $data ) && $data['uids']) {
		if (is_array( $data['uids'] )) {
			$uid_str = implode( ',', $data['uids'] );
		} else {
			$uid_str = $data['uids'];
		}
		$where = 'WHERE id IN (' . $uid_str . ')';
	}
	return $where;
}

/**
 * assemble a sql insert statement.
 *
 * Takes data stored in an array and converts it into a string that can be used to store the data in a mysql database.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param string $table
 *        	name of the database table.
 * @param array $rows
 *        	Data that should be stored in the table. An array of the form:
 *        	[0] => array ( "column_name" => value, "column2" => value2, ...)
 *        	[1] => array ( "column_name" => othervalue, "column2" => othervalue2, ...).
 * @return string Returns the sql statement that inserts the data into the database table.
 */
function assemble_sql_insert($dbh, $table, $rows) {
	$sql = 'INSERT INTO ' . $table . ' (`' . implode( "`, `", array_keys( $rows[0] ) ) . '`) VALUES ';
	$values = array ();
	foreach ( $rows as $row ) {
		$values[] = "(" . implode( ", ", array_map( array (
				$dbh,
				'quote'
		), $row ) ) . ")";
	}
	$sql .= implode( ", ", $values );
	return $sql;
}

/**
 * Fetch a table from the database.
 * Group results by row.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param string $table
 *        	name of the database table.
 * @param string $where
 *        	where clause that specifies which rows should be fetched. By default the where clause is empty and all rows are fetched.
 * @return array Returns the database table as an array of the form:
 *         [0] => array ( "column_name" => value, "column2" => value2, ...)
 *         [1] => array ( "column_name" => othervalue, "column2" => othervalue2, ...).
 */
function get_db_data($dbh, $debug = false, $table = 'stars', $where = '') {
	$result = array ();
	foreach ( $dbh->query( 'SELECT * FROM ' . $table . ' ' . $where ) as $row ) { // Fetch the data
		if ($debug > 2) {
			echo '<pre> row:';
			print_r( $row );
			echo '</pre>';
		}
		foreach ( $row as $key => $value ) {
			if (is_int( $key )) {
				unset( $row[$key] );
			}
		}
		$result[] = $row;
	}
	return $result;
}

/**
 * Fetch a table from the database.
 * Group results by column.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @return array Returns the contents as an array of the form:
 *         ['column_name'] => array ( "0" => value, "1" => value2, ...)
 *         ['column2'] => array ( "0" => othervalue, "1" => othervalue2, ...).
 */
function get_db_data_by_columns($dbh, $debug = false, $table = 'star_types', $where = '') {
	$result = get_db_data( $dbh, $debug, $table, $where );
	$result_by_column = array ();
	foreach ( $result as $row ) {
		foreach ( $row as $key => $val ) {
			if ($val !== NULL) {
				$result_by_column[$key][] = $val;
			}
		}
	}
	return $result_by_column;
}

/**
 * Store data in the database.
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param string $table
 *        	name of the database table.
 * @param array $data
 *        	The data to be stored as array of the form:
 *        	[0] => array ( "column_name" => value, "column2" => value2, ...)
 *        	[1] => array ( "column_name" => othervalue, "column2" => othervalue2, ...).
 * @return array boolean return values of the execute function of the database statement handler.
 */
function store_data($dbh, $debug, $table, $data) {
	$set = [ ];
	foreach ( array_keys( reset( $data ) ) as $column ) {
		if ($column !== 'id') {
			$set[] = $column . '=:' . $column;
		}
	}
	$set = implode( ',', $set );
	$sth = $dbh->prepare( 'UPDATE ' . $table . ' SET ' . $set . ' WHERE id LIKE :id' );
	foreach ( $data as $row ) {
		$result[] = $sth->execute( $row );
	}
	return $result;
}

/**
 * stores user input in the database
 *
 * @param object $dbh
 *        	PDO database handler.
 * @param int $debug
 *        	debugging level.
 * @param array $data
 *        	array of the form:
 *        	[table_name => [
 *        	id1 => [column_name1 => value1, column_name2 => value2 ...],
 *        	id2 => [column_name1 => value3, column_name2 => value4 ...]
 *        	],
 *        	table_name2 => [...]
 *        	].
 * @return array
 */
function store_user_input($dbh, $debug, $data) {
	$storable = get_db_data_by_columns( $dbh, $debug, 'user_writable_columns' );
	$sql = '';
	$result = [ ];
	foreach ( $storable as $table => $columns ) {
		if (array_key_exists( $table, $data ) && is_array( $data[$table] )) {
			$col_names = array_flip( array_values( $columns ) );
			$new_data = [ ];
			foreach ( $data[$table] as $id => $row ) {
				$new_data[$id] = array_intersect_key( $row, $col_names );
				$new_data[$id]['id'] = $id;
			}
			$result = array_merge( $result, store_data( $dbh, $debug, $table, $new_data ) );
		}
	}
	return $result;
}

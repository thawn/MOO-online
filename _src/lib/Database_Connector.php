<?php
class Database_ConnectorException extends Exception {
}

/**
 *
 * @author Till Korten
 *        
 */
class Database_Connector {
	
	/**
	 *
	 * @var object PDO database handler object.
	 */
	protected $dbh;
	
	/**
	 *
	 * @var int $debug debug level. 0 means no debugging.
	 */
	public $debug = 0;
	
	/**
	 * the constructor establishes the database connection
	 *
	 * @param string $db
	 * @param string $user
	 * @param string $pw
	 */
	public function __construct(string $db = "mooo", string $user = "mooo", string $pw = "mooo") {
		try {
			$this->dbh = new PDO( 'mysql:host=localhost;dbname=' . $db, $user, $pw, array (
					PDO::ATTR_PERSISTENT => true 
			) );
		} catch ( PDOException $e ) {
			print "Error!: " . $e->getMessage() . "<br/>";
			die();
		}
	}
	public function get_dbh() {
		return $this->dbh;
	}
	
	/**
	 * Fetch a table from the database.
	 * Group results by row.
	 *
	 * @param string $table
	 *        	name of the database table.
	 * @param string $where
	 *        	where clause that specifies which rows should be fetched. By default the where clause is empty and all rows are fetched.
	 * @return array Returns the database table as an array of the form:
	 *         [0] => array ( "column_name" => value, "column2" => value2, ...)
	 *         [1] => array ( "column_name" => othervalue, "column2" => othervalue2, ...).
	 */
	public function get_db_data(string $table = 'stars', string $where = '') {
		return $this->get_db_table( $table, $where );
	}
	
	/**
	 * Alias for get_db_data that should not be overridden by subclasses.
	 * Allows fetching other tables from database in subclasses.
	 *
	 * @see Database_Connector::get_db_data()
	 */
	protected function get_db_table(string $table = 'stars', string $where = '') {
		$stmt = $this->dbh->query( 'SELECT * FROM `' . $table . '` ' . $where );
		return $stmt->fetchAll( PDO::FETCH_ASSOC );
	}
	
	/**
	 * Fetch a table from the database.
	 * Group results by column.
	 *
	 * @param string $table
	 *        	name of the database table.
	 * @param string $where
	 *        	where clause that specifies which rows should be fetched. By default the where clause is empty and all rows are fetched.
	 * @param array $rows
	 *        	if provided, the row array $rows will be converted to column format.
	 * @return array Returns the contents as an array of the form:
	 *         ['column_name'] => array ( "0" => value, "1" => value2, ...)
	 *         ['column2'] => array ( "0" => othervalue, "1" => othervalue2, ...).
	 */
	public function get_db_data_by_columns(string $table = 'star_types', string $where = '') {
		return $this->convert_rows_to_columns($this->get_db_data( $table, $where ));
	}
	
	public static function convert_rows_to_columns($rows) {
		$result_by_column = array ();
		foreach ( $rows as $row ) {
			foreach ( $row as $key => $val ) {
				if ($val !== NULL) {
					$result_by_column[$key][] = $val;
				}
			}
		}
		return $result_by_column;
	}
	
	/**
	 * Validate if $rows has the correct format.
	 *
	 * @param array $rows
	 * @throws Database_ConnectorException
	 * @return array
	 */
	protected function check_rows(array $rows) {
		$column_names = array_keys( reset( $rows ) );
		if (! $column_names) {
			throw new Database_ConnectorException( 'Row data was not well formed. $row should be of the form: [0 => ["column_name" => value, "column2" => value2, ...], ...].' );
		}
		foreach ( $rows as $row ) {
			if (array_keys( $row ) != $column_names) {
				throw new Database_ConnectorException( 'All rows in the data must have the same fields. $row should be of the form: [0 => ["column_name" => value, "column2" => value2, ...], ...].' );
			}
		}
		return $column_names;
	}
	
	/**
	 * Stores rows in the database using the given sql statement.
	 * Internal function used by insert and update.
	 *
	 * @param array $rows
	 * @param string $sql
	 * @throws Exception
	 * @return array
	 */
	protected function store_rows(array $rows, string $sql) {
		try {
			$this->dbh->beginTransaction();
			$sth = $this->dbh->prepare( $sql );
			foreach ( $rows as $row ) {
				$result[] = $sth->execute( $row );
			}
			$this->dbh->commit();
		} catch ( Exception $e ) {
			$this->dbh->rollBack();
			throw $e;
		}
		return $result;
	}
	
	/**
	 * Update data in the database.
	 *
	 * @param array $rows
	 *        	The data to be stored as array of the form:
	 *        	[0 => ["column_name" => value, "column2" => value2, ...],
	 *        	1 => ["column_name" => othervalue, "column2" => othervalue2, ...],
	 *        	...]
	 * @param string $table
	 *        	name of the database table.
	 * @param string $primary_key
	 *        	column name of the table's primary key.
	 * @return array return values of the execute function of the database statement handler.
	 */
	public function update(array $rows, string $table, string $primary_key = 'id') {
		$column_names = $this->check_rows( $rows );
		foreach ( $column_names as $column ) {
			if ($column !== $primary_key) {
				$set[] = '`' . $column . '`=:' . $column;
			}
		}
		$set = implode( ',', $set );
		$sql = 'UPDATE `' . $table . '` SET ' . $set . ' WHERE `' . $primary_key . '` LIKE :' . $primary_key;
		return $this->store_rows( $rows, $sql );
	}
	
	/**
	 * Insert new data into the database.
	 *
	 * @param array $rows
	 *        	The data to be stored as array of the form:
	 *        	[0 => ["column_name" => value, "column2" => value2, ...],
	 *        	1 => ["column_name" => othervalue, "column2" => othervalue2, ...],
	 *        	...]
	 * @param string $table
	 *        	name of the database table.
	 * @return array
	 */
	public function insert(array $rows, string $table) {
		$column_names = array_keys( reset( $rows ) );
		if (! $column_names) {
			throw new Database_ConnectorException( 'Row data to be inserted into ' . $table . ' was not well formed. $row should be of the form: [0 => ["column_name" => value, "column2" => value2, ...], ...].' );
		}
		$sql = 'INSERT INTO `' . $table . '` (`' . implode( "`, `", $column_names ) . '`) VALUES ';
		$sql .= '(:' . implode( ', :', $column_names ) . ')';
		return $this->store_rows( $rows, $sql );
	}
	
	/**
	 * stores user input in the database.
	 * Checks the 'user_writable_columns' table for permissions first.
	 *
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
	public function store_user_input(array $data) {
		$storable = $this->get_db_data_by_columns( 'user_writable_columns' );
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
				$result = array_merge( $result, $this->update( $new_data, $table ) );
			}
		}
		return $result;
	}
	
	/**
	 * Delete rows matching values in $row_ids in $column from $table.
	 *
	 * @param array $row_ids
	 * @param string $column
	 * @param string $table
	 */
	public function delete(array $row_ids, string $column, string $table) {
		$sql = 'DELETE FROM `' . $table . '` WHERE `' . $column . '` IN ("' . implode( '", "', $row_ids ) . '")';
		$this->dbh->exec( $sql );
	}
}
?>

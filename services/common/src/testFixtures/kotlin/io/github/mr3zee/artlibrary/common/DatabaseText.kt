package io.github.mr3zee.artlibrary.common

import java.sql.DriverManager

/** Returns the names of the tables that have [text] in some row. */
fun DatabaseConfig.tablesWith(text: String): List<String> = DriverManager.getConnection(jdbcUrl, user, password).use { connection ->
    connection.createStatement().use { statement ->
        val tables = statement.executeQuery("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1").use { rows ->
            buildList { while (rows.next()) add(rows.getString(1)) }
        }
        tables.filter { table ->
            connection.prepareStatement("SELECT count(*) FROM \"$table\" t WHERE strpos(t::text, ?) > 0").use { query ->
                query.setString(1, text)
                query.executeQuery().use { it.next() && it.getInt(1) > 0 }
            }
        }
    }
}
